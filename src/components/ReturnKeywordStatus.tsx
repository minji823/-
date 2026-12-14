'use client';

import { AlertCircle, CheckCircle2, Info, Loader2, RotateCcw, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  checkReturnKeywordsAction,
  reviewReturnKeywordsAction,
  type KeywordCheckResult,
} from '@/lib/actions/return-keyword-check';
import { keywordHashtag } from '@/lib/domain';

export type KeywordCheckState =
  | { phase: 'idle' }
  | { phase: 'checking' }
  | { phase: 'done'; result: KeywordCheckResult };

// 후기 URL을 입력하고 잠시 멈추면 글을 조회해 필수 삽입 키워드를 대조한다.
// 신청 폼의 블로그 URL 확인(useNaverBlogCheck)과 같은 규약 — 디바운스 후 서버 액션.
//
// 제출 버튼이 아니라 입력 시점에 도는 이유: 제출을 눌러서야 알게 되면 이미 글을 다
// 쓴 뒤라 제목을 고치는 비용이 크다. 조회는 글 1건당 모바일 페이지 1회 요청이다.
export function useReturnKeywordCheck(
  applicationId: string,
  url: string,
  debounceMs = 800,
): KeywordCheckState {
  const [state, setState] = useState<KeywordCheckState>({ phase: 'idle' });

  useEffect(() => {
    const trimmed = url.trim();
    // 주소 형태가 되기 전에는 요청하지 않는다 — 타이핑 중간마다 외부로 나가지 않게.
    if (!/^https?:\/\/\S+$/.test(trimmed)) {
      setState({ phase: 'idle' });
      return;
    }
    setState({ phase: 'checking' });
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await checkReturnKeywordsAction(applicationId, trimmed);
        if (!cancelled) setState({ phase: 'done', result });
      } catch {
        // 실패를 불합격으로 읽지 않는다 — 판정 불가는 제출을 막지 않는다.
        if (!cancelled) setState({ phase: 'done', result: { status: 'unknown' } });
      }
    }, debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [applicationId, url, debounceMs]);

  return state;
}

// 제출 전에 확인 창을 띄워야 하는지. 키워드 검사는 **제출을 막지 않는다** —
// 사용자 편의를 위한 안내이고, 최종 판단은 검수자가 한다. 다만 키워드가 빠졌거나
// 확인 자체가 안 된 상태로 그냥 넘어가면 나중에 승인 거절로 이어지므로, 그 위험을
// 한 번 알리고 사용자가 선택하게 한다.
//
// 조건을 뒤집어 쓴다: **"전부 들어있다고 확인됐다"거나 "검사할 키워드가 없다"가
// 아니면 확인 창을 띄운다.** 이렇게 두면 나중에 상태를 추가해도 기본이 "확인 받기"라
// 조용히 넘어가는 경로가 생기지 않는다.
export function keywordCheckNeedsConfirm(state: KeywordCheckState): boolean {
  if (state.phase !== 'done') return true;
  const { result } = state;
  if (result.status === 'no_keywords') return false;
  if (result.status === 'checked' && result.missing.length === 0) return false;
  return true;
}

// 어드민·입점사 검수 화면용. 인플루언서 쪽과 달리 URL을 타이핑하지 않으므로
// 디바운스가 필요 없고, 창을 열 때 저장된 URL들로 한 번 조회한 뒤 「다시 확인」으로
// 재조회한다 — 인플루언서가 제목을 고쳤다고 알려왔을 때 그 자리에서 확인할 수 있다.
//
// 검수자가 스스로 확인하는 값이므로 인플루언서가 본 결과를 신뢰하지 않는다(제출
// 시점 이후 제목이 바뀌었을 수 있다).
//
// **링크 전체를 한 번에 조회하고 「다시 확인」만 행 단위**다: 마운트 때 링크마다
// 액션을 부르면 인증·지원건 조회가 링크 수만큼 반복되지만, 재조회는 "3번 글만
// 고쳤다"는 연락을 받고 그 한 건을 보는 동선이라 행마다 있어야 한다.
export function useReviewKeywordChecks(
  applicationId: string,
  linkCount: number,
): { states: KeywordCheckState[]; recheck: (linkIndex: number) => void } {
  const [states, setStates] = useState<KeywordCheckState[]>(() =>
    // 초기값을 'checking'으로 둔다 — 마운트 직후 바로 조회하므로 사실과 맞고,
    // effect 안에서 동기 setState를 하지 않게 된다(cascading render 경고 회피).
    Array.from({ length: linkCount }, () => ({ phase: 'checking' })),
  );

  useEffect(() => {
    let cancelled = false;
    reviewReturnKeywordsAction(applicationId).then(
      (items) => {
        if (cancelled) return;
        setStates(
          Array.from({ length: linkCount }, (_, i) =>
            items[i]
              ? { phase: 'done', result: items[i].result }
              : { phase: 'done', result: { status: 'unknown' } },
          ),
        );
      },
      () => {
        if (!cancelled) {
          setStates(
            Array.from({ length: linkCount }, () => ({
              phase: 'done',
              result: { status: 'unknown' },
            })),
          );
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [applicationId, linkCount]);

  const recheck = (linkIndex: number) => {
    const put = (state: KeywordCheckState) =>
      setStates((prev) => prev.map((s, i) => (i === linkIndex ? state : s)));
    put({ phase: 'checking' });
    reviewReturnKeywordsAction(applicationId, linkIndex).then(
      (items) =>
        put(
          items[0]
            ? { phase: 'done', result: items[0].result }
            : { phase: 'done', result: { status: 'unknown' } },
        ),
      () => put({ phase: 'done', result: { status: 'unknown' } }),
    );
  };

  return { states, recheck };
}

// 링크 한 건의 검수용 키워드 블록. 상태·재조회는 위 훅이 소유한다.
export function ReviewKeywordCheck({
  state,
  onRecheck,
}: {
  state: KeywordCheckState;
  onRecheck: () => void;
}) {
  // 검사할 키워드가 없는 캠페인이면 이 블록을 통째로 감춘다 — 없는 규칙에 대한
  // 빈 자리를 남기지 않는다.
  if (state.phase === 'done' && state.result.status === 'no_keywords') return null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-muted-foreground text-sm">필수 키워드</div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRecheck}
          disabled={state.phase === 'checking'}
          className="text-xs"
        >
          <RotateCcw className="size-3" />
          다시 확인
        </Button>
      </div>
      <ReturnKeywordStatus state={state} audience="reviewer" />
    </div>
  );
}

// 같은 결과를 인플루언서와 검수자 양쪽에 보여주므로, 상대가 할 일이 다른 두 문구만
// 대상에 따라 갈린다 — 검수자에게 "검수자가 확인합니다"라고 쓰면 말이 되지 않는다.
export function ReturnKeywordStatus({
  state,
  audience = 'influencer',
}: {
  state: KeywordCheckState;
  audience?: 'influencer' | 'reviewer';
}) {
  const isReviewer = audience === 'reviewer';
  if (state.phase === 'idle') return null;
  if (state.phase === 'checking') {
    return (
      <Line tone="muted" icon={<Loader2 className="h-3.5 w-3.5 animate-spin" />}>
        키워드 삽입 여부를 확인하는 중…
      </Line>
    );
  }

  const { result } = state;
  switch (result.status) {
    // 검사할 것이 없거나 대상이 아니면 아무 말도 하지 않는다 — 없는 규칙을
    // 안내하면 사용자가 뭘 더 해야 하나 찾게 된다.
    case 'no_keywords':
      return null;
    case 'not_supported':
      return (
        <Line tone="muted" icon={<Info className="h-3.5 w-3.5" />}>
          네이버 블로그 글이 아니어서 키워드 자동 확인을 건너뜁니다.
          {isReviewer ? ' 게시물을 직접 열어 확인해주세요.' : ' 검수자가 직접 확인합니다.'}
        </Line>
      );
    case 'not_found':
      return (
        <Line tone="warn" icon={<AlertCircle className="h-3.5 w-3.5" />}>
          글을 열 수 없습니다. 삭제되었거나 비공개 상태인지 확인해주세요.
        </Line>
      );
    case 'unknown':
      return (
        <Line tone="muted" icon={<Info className="h-3.5 w-3.5" />}>
          지금은 키워드를 자동으로 확인할 수 없었습니다.
          {isReviewer
            ? ' 잠시 후 「다시 확인」을 눌러보거나 게시물을 직접 열어주세요.'
            : ' 제출은 그대로 가능하며 검수자가 확인합니다.'}
        </Line>
      );
    case 'checked': {
      if (result.missing.length === 0) {
        return (
          <Line tone="ok" icon={<CheckCircle2 className="h-3.5 w-3.5" />}>
            제목에 필수 키워드가 모두 포함되어 있습니다.
          </Line>
        );
      }
      return (
        <div className="space-y-1">
          {/* 제출을 막지 않으므로 destructive(오류)가 아니라 경고 색으로 둔다 —
              빨간 글씨 옆에 활성화된 제출 버튼이 있으면 서로 어긋나 보인다. */}
          <Line tone="warn" icon={<XCircle className="h-3.5 w-3.5" />}>
            글 제목에 빠진 키워드가 있습니다: {result.missing.map(keywordHashtag).join(' ')}
          </Line>
          {/* 불러온 제목을 함께 보여준다 — 다른 글 URL을 붙였거나 제목을 고쳤는데
              반영이 안 된 경우를 사용자가 스스로 알아챌 수 있다. */}
          <p className="text-muted-foreground pl-5 text-xs break-all">현재 제목: {result.title}</p>
        </div>
      );
    }
  }
}

function Line({
  children,
  icon,
  tone,
}: {
  children: React.ReactNode;
  icon: React.ReactNode;
  tone: 'muted' | 'ok' | 'warn' | 'bad';
}) {
  const toneClass = {
    muted: 'text-muted-foreground',
    ok: 'text-green-700',
    warn: 'text-yellow-700',
    bad: 'text-destructive',
  }[tone];
  return (
    <div className={`flex items-start gap-1.5 text-sm ${toneClass}`}>
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span>{children}</span>
    </div>
  );
}
