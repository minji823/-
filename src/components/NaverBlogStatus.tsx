'use client';

import { CalendarDays, CheckCircle2, Eye, FileText, Loader2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

import { VerifiedSocialRow } from '@/components/SocialVerifiedInfo';
import { checkNaverBlogAction } from '@/lib/actions/naver-blog';
import { formatCountKo, type VerifiedSocial } from '@/lib/domain/verified-social';
import type { NaverBlogCheck } from '@/lib/naver-blog';
import { normalizeSocialUrl, socialUrlFormatError } from '@/lib/social/url';

// 라이브 체크 결과(ok)를 저장 스냅샷과 같은 모양으로 — 저장 전 미리보기를
// 저장 후와 **같은 UI(VerifiedSocialRow)로, 같은 값**으로 보여주기 위함.
//
// 예전에는 블로그명만 남기고 수치를 버렸다. 근거가 기록된 적 없는 표시 선택이었고,
// 같은 화면의 유튜브는 편집 중에도 구독자·평균 조회수를 보여줘 서로 어긋났다.
// 수치는 이 시점에 이미 받아와 클라이언트에 있으므로 버릴 이유가 없다 — 저장 전에
// "저장하면 이렇게 보인다"를 그대로 확인할 수 있어야 한다.
function toPreviewSocial(r: Extract<NaverBlogCheck, { status: 'ok' }>): VerifiedSocial {
  return {
    platform: 'blog',
    url: `https://blog.naver.com/${r.blogId}`,
    verified: true,
    // 저장된 스냅샷이 아니라 방금 조회한 값이라는 표시. 화면에 쓰이지 않는다.
    verifiedAt: new Date(0).toISOString(),
    title: r.blogTitle,
    handle: null,
    imageUrl: null,
    followers: null,
    following: null,
    posts: null,
    subscribers: null,
    subscribersText: null,
    avgViews: null,
    videoCount: null,
    dailyVisitors: r.dailyVisitors,
    totalVisitors: r.totalVisitors,
    neighbors: r.neighbors,
    recentPostCount: r.recentPostCount,
    latestPostAt: r.latestPostAt,
  };
}

type CheckState =
  | { phase: 'idle' }
  | { phase: 'invalid'; message: string } // 형식 오류 (클라이언트에서 즉시 판별)
  | { phase: 'checking' }
  | { phase: 'done'; result: NaverBlogCheck };

// 입력 URL을 디바운스해 네이버 블로그 RSS 검증 결과를 가져온다. 신청 폼/내 정보
// 탭이 공유. 표시 전용 — 제출 차단은 서버 액션이 별도로 한다. 형식 검사는 제출
// 액션과 같은 정규화·판정(socialUrlFormatError)을 클라이언트에서 즉시 하고, 형식이
// 맞을 때만 서버에 실재 여부를 묻는다.
export function useNaverBlogCheck(url: string, debounceMs = 600): CheckState {
  const [state, setState] = useState<CheckState>({ phase: 'idle' });

  useEffect(() => {
    const normalized = normalizeSocialUrl(url);
    if (!normalized) {
      setState({ phase: 'idle' });
      return;
    }
    const formatError = socialUrlFormatError('blog', normalized);
    if (formatError) {
      setState({ phase: 'invalid', message: formatError });
      return;
    }
    setState({ phase: 'checking' });
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await checkNaverBlogAction(normalized);
        if (!cancelled) setState({ phase: 'done', result });
      } catch {
        if (!cancelled) setState({ phase: 'idle' });
      }
    }, debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [url, debounceMs]);

  return state;
}

function formatDate(rfc822: string | null): string | null {
  if (!rfc822) return null;
  const d = new Date(rfc822);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
}

// preview=true: 성공 시 저장 후와 같은 행(VerifiedSocialRow)으로 표시 — 저장 전에
// 결과를 그대로 확인하는 용도.
// detailed=false: "확인됨: 블로그명"만. detailed=true: 소개·최근 글 날짜·최근 글 수까지.
export function NaverBlogStatus({
  state,
  detailed = false,
  preview = false,
}: {
  state: CheckState;
  detailed?: boolean;
  preview?: boolean;
}) {
  if (state.phase === 'idle') return null;
  if (state.phase === 'invalid') {
    return (
      <p className="text-destructive flex items-center gap-1 text-sm">
        <XCircle className="h-4 w-4 shrink-0" />
        {state.message}
      </p>
    );
  }
  if (state.phase === 'checking') {
    return (
      <p className="text-muted-foreground flex items-center gap-1 text-xs">
        <Loader2 className="h-3 w-3 animate-spin" />
        블로그 확인 중...
      </p>
    );
  }

  const r = state.result;
  if (r.status === 'not_found') {
    return (
      <p className="text-destructive flex items-center gap-1 text-sm">
        <XCircle className="h-4 w-4 shrink-0" />
        존재하지 않는 네이버 블로그입니다. URL을 다시 확인해주세요.
      </p>
    );
  }
  if (r.status !== 'ok') {
    // unknown(네트워크·파싱 실패) — 판별 불가라 표시는 생략한다. 제출 시 서버가 새 URL이면
    // 재시도를 안내하고 막는다(collectSocialForSubmit). not_naver는 위 형식 검사에서 걸러진다.
    return null;
  }

  if (preview) {
    // "확인됨" 강조 없이, 저장 후와 같은 행으로. 소유권(초록 인증됨)은 저장된
    // 블로그에만 붙는 것이라 여기서는 끈다.
    return (
      <VerifiedSocialRow
        social={toPreviewSocial(r)}
        showLink={false}
        showVerified={false}
        showOwnership={false}
      />
    );
  }

  if (!detailed) {
    return (
      <p className="text-success flex items-center gap-1 text-sm">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        확인됨: {r.blogTitle}
      </p>
    );
  }

  const latest = formatDate(r.latestPostAt);
  return (
    <div className="border-success/30 space-y-1.5 rounded-md border bg-green-50/50 p-3 dark:bg-green-950/20">
      <p className="flex items-center gap-1.5 text-sm font-medium text-green-700 dark:text-green-500">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        확인됨: {r.blogTitle}
      </p>
      {r.description && (
        <p className="text-muted-foreground line-clamp-2 text-xs">{r.description}</p>
      )}
      <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {r.dailyVisitors != null && (
          <span className="flex items-center gap-1">
            <Eye className="h-3 w-3" />일 방문자 {formatCountKo(r.dailyVisitors)}명
          </span>
        )}
        {latest && (
          <span className="flex items-center gap-1">
            <CalendarDays className="h-3 w-3" />
            최근 글 {latest}
          </span>
        )}
        {r.recentPostCount > 0 && (
          <span className="flex items-center gap-1">
            <FileText className="h-3 w-3" />
            최근 글 {r.recentPostCount}개 (RSS 기준)
          </span>
        )}
      </div>
    </div>
  );
}
