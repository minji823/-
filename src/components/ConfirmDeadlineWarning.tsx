import { isConfirmDeadlinePassed, type ApplicationStatus, type CampaignType } from '@/lib/domain';

// 관리자가 이용일을 옮길 때(이용일 조정·변경 승인의 협의 날짜) 새 날짜가 참여 확정
// 기한을 넘기면 띄우는 경고. 막지는 않는다 — 그런 건은 관리자가 대행 확정하기로 했다
// (운영 결정 2026-10-12). 모르고 넘어가면 자정 cron이 취소하고 선정 건은 −5가 붙는다.
//
// 확정 전 상태(검토 대기·선정)에서만 의미가 있다. 이미 확정한 건은 기한과 무관하다.
export function ConfirmDeadlineWarning({
  status,
  campaignType,
  visitDate,
}: {
  status: ApplicationStatus;
  campaignType: CampaignType;
  visitDate: string;
}) {
  if (status !== 'pending' && status !== 'selected') return null;
  if (!visitDate || !isConfirmDeadlinePassed(campaignType, visitDate)) return null;

  return (
    <p className="text-destructive text-xs">
      새 이용일은 참여 확정 기한(이용일 3일 전)이 지났습니다. 오늘 자정 전에{' '}
      {status === 'pending' ? '선정 후 대행 확정' : '대행 확정'}하지 않으면 자동 취소됩니다.
    </p>
  );
}
