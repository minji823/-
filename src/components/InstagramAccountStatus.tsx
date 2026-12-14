'use client';

import { CheckCircle2, XCircle } from 'lucide-react';

import { normalizeSocialUrl, socialUrlFormatError } from '@/lib/social/url';

// 인스타그램은 서버에서 실재·지표를 안정적으로 확인할 수 없어(데이터센터 IP 차단)
// URL 형식만 검사한다. 순수 클라이언트 판별 — 네트워크 요청 없음. 판정은 제출
// 액션과 같은 normalizeSocialUrl → socialUrlFormatError.
export type IgFormatState =
  | { phase: 'idle' }
  | { phase: 'invalid'; message: string }
  | { phase: 'valid' };

export function useInstagramCheck(url: string): IgFormatState {
  const normalized = normalizeSocialUrl(url);
  if (!normalized) return { phase: 'idle' };
  const formatError = socialUrlFormatError('instagram', normalized);
  return formatError ? { phase: 'invalid', message: formatError } : { phase: 'valid' };
}

export function InstagramAccountStatus({ state }: { state: IgFormatState }) {
  if (state.phase === 'idle') return null;
  if (state.phase === 'invalid') {
    return (
      <p className="text-destructive flex items-center gap-1 text-xs">
        <XCircle className="h-3 w-3" />
        {state.message}
      </p>
    );
  }
  return (
    <p className="text-muted-foreground flex items-center gap-1 text-xs">
      <CheckCircle2 className="h-3 w-3" />
      올바른 인스타그램 URL 형식입니다.
    </p>
  );
}
