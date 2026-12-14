'use client';

import { Info } from 'lucide-react';

import {
  applicationFieldConfig,
  showsScheduleNotice,
  type ApplicationChangeSummary,
  type ApplicationStatus,
  type CampaignType,
} from '@/lib/domain';

import { Badge } from './ui/badge';

// 일정 변경 요청의 진행 상황. 신청한 뒤 아무 표시가 없으면 "처리되고 있나?"로
// 다시 문의가 들어오므로, 대기·승인·거절·이용 불가를 카드와 상세에 같은 문구로
// 보여준다. 표시는 항상 **최신 이력 한 건**에서만 나오므로 새 요청이 들어오면
// 이전 안내는 자연히 사라진다.
//
// **일정을 아직 손댈 수 있는 구간에서만 보인다** — showsScheduleNotice 참고.
// 체험단은 체험이 시작되면 사라진다(그 뒤 화면에는 콘텐츠 등록 마감일이 함께 있어
// "일정이 변경되었습니다"가 마감일 변경으로 오해된다). 기자단은 리턴 대기가 곧
// 변경 가능 구간이라 계속 보이므로, 문구를 「발행 가능일」로 못 박아 마감일과
// 구분한다. 지난 이력은 상세의 「변경 이력」 아코디언에 남는다.
export function ApplicationProgressBadge({
  summary,
  status,
  campaignType,
}: {
  summary: ApplicationChangeSummary;
  status: ApplicationStatus;
  campaignType: CampaignType;
}) {
  if (!showsScheduleNotice(status, campaignType)) return null;
  if (summary.pendingScheduleChange) {
    return <Badge className="bg-amber-500 text-white hover:bg-amber-500">일정 변경 요청 중</Badge>;
  }
  const outcome = summary.latestOutcome;
  if (outcome?.kind === 'schedule_rejected') {
    return <Badge variant="destructive">일정 변경 거절</Badge>;
  }
  if (outcome?.kind === 'unavailable_notice') {
    return <Badge variant="destructive">이용 불가</Badge>;
  }
  return null;
}

export function ApplicationProgressNotice({
  summary,
  status,
  campaignType,
}: {
  summary: ApplicationChangeSummary;
  status: ApplicationStatus;
  campaignType: CampaignType;
}) {
  if (!showsScheduleNotice(status, campaignType)) return null;
  // 체험단 「이용일」 / 기자단 「발행 가능일」. 안내 문구가 마감일과 헷갈리지 않게
  // 무슨 날짜인지 매번 이름을 붙인다.
  const dateLabel = applicationFieldConfig(campaignType).visitDateShortLabel;

  const pending = summary.pendingScheduleChange;
  if (pending) {
    return (
      <Notice>
        {dateLabel}을 {pending.visitDate}
        {pending.applicantTime ? ` ${pending.applicantTime}` : ''}로 변경 요청했습니다. 업체 측 확인
        후 안내드립니다.
      </Notice>
    );
  }

  const outcome = summary.latestOutcome;
  if (!outcome) return null;

  switch (outcome.kind) {
    case 'schedule_approved':
      // 요청한 날짜와 확정된 날짜가 다르면 협의로 조정된 것이라 그 사실을 밝힌다.
      return outcome.requestedVisitDate &&
        outcome.requestedVisitDate !== outcome.confirmedVisitDate ? (
        <Notice>
          요청하신 {outcome.requestedVisitDate} 대신 <strong>{outcome.confirmedVisitDate}</strong>로{' '}
          {dateLabel}이 확정되었습니다.
        </Notice>
      ) : (
        <Notice>{dateLabel}이 변경되었습니다.</Notice>
      );
    case 'schedule_adjusted':
      return (
        <Notice>
          {dateLabel}이 <strong>{outcome.confirmedVisitDate}</strong>로 변경되었습니다.
        </Notice>
      );
    case 'schedule_rejected':
      return (
        <Notice tone="destructive" reason={outcome.reason}>
          요청하신 일정으로 변경할 수 없습니다.
        </Notice>
      );
    case 'unavailable_notice':
      return (
        <Notice tone="destructive" reason={outcome.reason}>
          업체 사정으로 해당 일자 진행이 어렵습니다.
        </Notice>
      );
  }
}

function Notice({
  children,
  reason,
  tone = 'muted',
}: {
  children: React.ReactNode;
  // 관리자가 적어 보낸 사유. 안내 문구와 성격이 달라(우리 문장이 아니라 그쪽이
  // 쓴 원문) 색으로 강조하지 않고 별도 블록으로 인용한다.
  reason?: string;
  tone?: 'muted' | 'destructive';
}) {
  return (
    <div className="flex flex-col gap-2">
      <div
        className={
          tone === 'destructive'
            ? 'text-destructive flex items-center gap-1.5 text-sm'
            : 'text-muted-foreground flex items-center gap-1.5 text-sm'
        }
      >
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <p>{children}</p>
      </div>
      {reason && (
        <div className="bg-muted rounded p-3 text-sm">
          <div className="text-muted-foreground mb-1 text-xs">사유</div>
          <p className="whitespace-pre-wrap">{reason}</p>
        </div>
      )}
    </div>
  );
}
