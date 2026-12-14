'use client';

import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';

// 신청이 막힌 캠페인의 신청 버튼. 목록 카드와 상세 사이드바가 같은 것을 쓴다.
//
//   'closed'  — 모집이 끝났다(모두에게 같다)
//   'applied' — 이 사람이 이미 지원했다(재신청도 불가)
//
// **`disabled`를 쓰지 않는다.** 진짜 disabled 버튼은 포인터 이벤트를 삼켜서 클릭을
// 관측할 수 없고, 그러면 "왜 못 누르는지" 알려줄 기회가 사라진다. 예전에는 회색 버튼만
// 덩그러니 있어 사용자가 같은 자리를 반복해 눌렀다. 대신 `aria-disabled`로 상태를
// 알리고(보조기술은 이걸 읽는다) 클릭은 받아 토스트로 사유를 준다.
//
// 그래서 스타일도 손으로 붙인다: buttonVariants의 `disabled:opacity-50`은 `disabled`
// 속성이 있어야 걸린다. **`pointer-events-none`은 절대 따라 붙이면 안 된다** — 그 순간
// 클릭이 죽어 토스트가 사라진다. 포커스도 막지 않는다(키보드 사용자가 도달해 상태를
// 읽을 수 있어야 한다).
export type ApplyBlockedReason = 'closed' | 'applied';

const LABEL_KEY: Record<ApplyBlockedReason, string> = {
  closed: 'campaignList.applyClosed',
  applied: 'campaignList.applyAlreadyApplied',
};

const TOAST_KEY: Record<ApplyBlockedReason, string> = {
  closed: 'campaignList.applyClosedToast',
  applied: 'campaignList.applyAlreadyAppliedToast',
};

export function BlockedApplyButton({
  reason,
  size = 'default',
  className,
}: {
  reason: ApplyBlockedReason;
  size?: 'default' | 'lg';
  className?: string;
}) {
  const t = useTranslations();
  return (
    <Button
      aria-disabled
      size={size}
      className={cn('w-full cursor-not-allowed opacity-50', className)}
      onClick={() => toast.info(t(TOAST_KEY[reason]))}
    >
      {t(LABEL_KEY[reason])}
    </Button>
  );
}
