'use client';

import { Loader2, XCircle, Youtube } from 'lucide-react';
import { useEffect, useState } from 'react';

import { checkYouTubeChannelAction } from '@/lib/actions/youtube-channel';
import { formatCountKo } from '@/lib/domain/verified-social';
import { normalizeSocialUrl, socialUrlFormatError } from '@/lib/social/url';
import type { YouTubeChannelCheck } from '@/lib/social/youtube-channel';

type YtCheckState =
  | { phase: 'idle' }
  | { phase: 'invalid'; message: string } // 형식 오류 (클라이언트에서 즉시 판별)
  | { phase: 'checking' }
  | { phase: 'done'; result: YouTubeChannelCheck };

// 입력 URL을 디바운스해 유튜브 채널 실재를 확인. 형식 검사는 클라이언트에서 즉시
// (제출 액션과 같은 normalizeSocialUrl → socialUrlFormatError) 하고, 형식이 맞을 때만 서버 액션으로 존재 여부를 조회한다 —
// 잘못된 입력에 무거운 채널 페이지 요청을 날리지 않기 위함. 표시 전용 —
// 제출 차단은 updateMyProfileAction이 별도로 한다.
export function useYouTubeCheck(url: string, debounceMs = 700): YtCheckState {
  const [state, setState] = useState<YtCheckState>({ phase: 'idle' });

  useEffect(() => {
    const normalized = normalizeSocialUrl(url);
    if (!normalized) {
      setState({ phase: 'idle' });
      return;
    }
    const formatError = socialUrlFormatError('youtube', normalized);
    if (formatError) {
      setState({ phase: 'invalid', message: formatError });
      return;
    }
    setState({ phase: 'checking' });
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await checkYouTubeChannelAction(normalized);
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

export function YouTubeChannelStatus({ state }: { state: YtCheckState }) {
  if (state.phase === 'idle') return null;
  if (state.phase === 'invalid') {
    return (
      <p className="text-destructive flex items-center gap-1 text-xs">
        <XCircle className="h-3 w-3" />
        {state.message}
      </p>
    );
  }
  if (state.phase === 'checking') {
    return (
      <p className="text-muted-foreground flex items-center gap-1 text-xs">
        <Loader2 className="h-3 w-3 animate-spin" />
        채널 확인 중...
      </p>
    );
  }

  const r = state.result;
  if (r.status === 'not_found') {
    return (
      <p className="text-destructive flex items-center gap-1 text-xs">
        <XCircle className="h-3 w-3" />
        존재하지 않는 유튜브 채널입니다. URL을 다시 확인해주세요.
      </p>
    );
  }
  if (r.status !== 'ok') {
    // unknown(네트워크·파싱 실패) — 판별 불가라 표시는 생략한다. 제출 시 서버가 새 URL이면
    // 재시도를 안내하고 막는다(collectSocialForSubmit). not_youtube는 위 형식 검사에서 걸러진다.
    return null;
  }

  const subs = r.subscribersText ?? formatCountKo(r.subscribers);
  const avg = formatCountKo(r.avgViews);
  return (
    <p className="text-success flex items-center gap-1 text-xs">
      <Youtube className="h-3 w-3 shrink-0" />
      확인됨: {r.title}
      {r.handle ? ` (${r.handle})` : ''}
      {subs ? ` · 구독자 ${subs}` : ''}
      {avg ? ` · 평균 ${avg}회` : ''}
    </p>
  );
}
