'use client';

import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';

import {
  approveScheduleChangeAction,
  markChangeRequestReviewedAction,
  rejectScheduleChangeAction,
} from '@/lib/actions/application-changes';
import {
  REJECT_REASON_PRESETS,
  visitWindowNotice,
  type ApplicationStatus,
  type CampaignType,
  type VisitWindow,
} from '@/lib/domain';
import type { AdminApplicationRow } from '@/lib/queries/admin-applications';

import { ConfirmDeadlineWarning } from './ConfirmDeadlineWarning';
import { Button } from './ui/button';
import { DatePicker } from './ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';
import { VisitTimePicker } from './VisitTimePicker';

export interface ChangeRequestTarget {
  applicantName: string;
  campaignTitle: string;
  collectsApplicantTime: boolean;
  // 캠페인이 정한 이용 가능 기간·불가일. 관리자 경로라 **기간만 하드**로 걸고
  // 불가일은 회색 표시 + 경고에 그친다 — 이 창은 업체와 협의를 마친 결과를
  // 반영하는 자리라, 예외적으로 휴무일에 받아주기로 한 건을 막으면 처리할 경로가
  // 사라진다(§domain/visit-window의 enforceBlocked 주석).
  visitWindow: VisitWindow;
  // 협의 날짜가 참여 확정 기한을 넘기는지 경고하는 데 쓴다(ConfirmDeadlineWarning).
  status: ApplicationStatus;
  campaignType: CampaignType;
  currentVisitDate: string;
  currentApplicantTime?: string;
  request: NonNullable<AdminApplicationRow['pendingChangeRequest']>;
}

type Step = 'review' | 'approve' | 'reject';

// 일정 변경 요청 검토. 회의 요청대로 바깥 클릭이 아니라 우측 상단 X(또는 닫기
// 버튼)로만 닫는다 — 승인/거절 한가운데서 실수로 닫히면 다시 찾아 들어와야 한다.
export function ChangeRequestReviewDialog({
  target,
  onClose,
  onProcessed,
}: {
  target: ChangeRequestTarget | null;
  onClose: () => void;
  onProcessed: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-w-lg"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        {target && <ReviewBody target={target} onClose={onClose} onProcessed={onProcessed} />}
      </DialogContent>
    </Dialog>
  );
}

function ReviewBody({
  target,
  onClose,
  onProcessed,
}: {
  target: ChangeRequestTarget;
  onClose: () => void;
  onProcessed: () => void;
}) {
  const [step, setStep] = useState<Step>('review');
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // 승인 시 확정할 값. 기본은 인플루언서가 요청한 날짜/시간이고, 업체와 협의해
  // 다른 날짜로 확정할 때만 관리자가 고친다.
  const [visitDate, setVisitDate] = useState(target.request.requestedVisitDate);
  const [applicantTime, setApplicantTime] = useState(target.request.requestedApplicantTime ?? '');
  const [rejectReason, setRejectReason] = useState('');

  // 창을 연 것 자체가 "확인"이다 — 헤더 알림 뱃지의 미확인 수에서 빠진다.
  // 실패해도 검토 자체는 계속할 수 있어야 하므로 결과를 화면에 띄우지 않는다.
  useEffect(() => {
    if (target.request.reviewed) return;
    void markChangeRequestReviewedAction(target.request.id).then((result) => {
      if (!result.ok) console.error('[changeRequest] mark reviewed failed', result.error);
    });
  }, [target.request.id, target.request.reviewed]);

  const approve = () => {
    setError(null);
    startTransition(async () => {
      const result = await approveScheduleChangeAction({
        changeId: target.request.id,
        visitDate,
        applicantTime: target.collectsApplicantTime ? applicantTime : undefined,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('일정 변경을 승인했습니다.', { description: `확정 이용일 ${visitDate}` });
      onProcessed();
    });
  };

  const reject = () => {
    setError(null);
    startTransition(async () => {
      const result = await rejectScheduleChangeAction({
        changeId: target.request.id,
        rejectReason,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('일정 변경을 거절했습니다.');
      onProcessed();
    });
  };

  const currentLabel = target.currentApplicantTime
    ? `${target.currentVisitDate} ${target.currentApplicantTime}`
    : target.currentVisitDate;
  const requestedLabel = target.request.requestedApplicantTime
    ? `${target.request.requestedVisitDate} ${target.request.requestedApplicantTime}`
    : target.request.requestedVisitDate;

  if (step === 'approve') {
    return (
      <>
        <DialogHeader>
          <DialogTitle>일정 변경 승인</DialogTitle>
          <DialogDescription>
            요청 날짜와 다르게 확정하려면 인플루언서와 협의를 마친 뒤 진행해 주세요.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="approve-visitDate">확정할 이용일 *</Label>
            <DatePicker
              id="approve-visitDate"
              value={visitDate}
              onChange={setVisitDate}
              placeholder="확정할 이용일 선택"
              fromDate={target.visitWindow.startAt}
              toDate={target.visitWindow.endAt}
            />
            {visitWindowNotice(target.visitWindow) && (
              <p className="text-muted-foreground text-xs">
                {visitWindowNotice(target.visitWindow)}
              </p>
            )}
            {/* 불가일은 막지 않고 알리기만 한다 — 협의 결과를 반영하는 자리다. */}
            {target.visitWindow.blockedDates.includes(visitDate) && (
              <p className="text-sm text-yellow-700">
                {visitDate}은 이용 불가로 지정된 날짜입니다. 업체와 협의된 날짜가 맞는지 확인해
                주세요.
              </p>
            )}
          </div>
          {target.collectsApplicantTime && (
            <div className="space-y-2">
              <Label htmlFor="approve-applicantTime">확정할 이용 시간</Label>
              <VisitTimePicker
                id="approve-applicantTime"
                value={applicantTime}
                onChange={setApplicantTime}
              />
            </div>
          )}
          {visitDate !== target.request.requestedVisitDate && (
            <p className="text-sm text-yellow-700">
              요청한 {target.request.requestedVisitDate} 대신 {visitDate}로 확정됩니다.
            </p>
          )}
          <ConfirmDeadlineWarning
            status={target.status}
            campaignType={target.campaignType}
            visitDate={visitDate}
          />
          {error && <p className="text-destructive text-sm">{error}</p>}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setStep('review')} disabled={pending}>
            닫기
          </Button>
          <Button onClick={approve} disabled={pending || !visitDate}>
            {pending ? '처리 중...' : '확정하기'}
          </Button>
        </DialogFooter>
      </>
    );
  }

  if (step === 'reject') {
    return (
      <>
        <DialogHeader>
          <DialogTitle>일정 변경 거절</DialogTitle>
          <DialogDescription>입력한 사유가 인플루언서에게 그대로 전달됩니다.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="flex flex-wrap gap-2">
            {REJECT_REASON_PRESETS.map((preset) => (
              <Button
                key={preset}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRejectReason(preset)}
              >
                {preset}
              </Button>
            ))}
          </div>
          <div className="space-y-2">
            <Label htmlFor="reject-reason">거절 사유 *</Label>
            <Textarea
              id="reject-reason"
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="거절 사유를 입력하거나 위 문구를 눌러 채우세요."
            />
          </div>
          {error && <p className="text-destructive text-sm">{error}</p>}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setStep('review')} disabled={pending}>
            닫기
          </Button>
          <Button variant="destructive" onClick={reject} disabled={pending || !rejectReason.trim()}>
            {pending ? '처리 중...' : '거절하기'}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>일정 변경 요청</DialogTitle>
        <DialogDescription>
          {target.applicantName} · {target.campaignTitle}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 py-2">
        <dl className="grid grid-cols-[5rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted-foreground">요청 일시</dt>
          <dd>{target.request.requestedAt.slice(0, 16).replace('T', ' ')}</dd>
          <dt className="text-muted-foreground">변경 전</dt>
          <dd className="font-medium">{currentLabel}</dd>
          <dt className="text-muted-foreground">변경 후</dt>
          <dd className="font-medium">{requestedLabel}</dd>
        </dl>

        <div className="space-y-1">
          <h3 className="text-sm font-semibold">변경 사유</h3>
          <p className="bg-muted rounded p-3 text-sm whitespace-pre-wrap">
            {target.request.reason || '(사유 없음)'}
          </p>
        </div>

        {error && <p className="text-destructive text-sm">{error}</p>}
      </div>

      <DialogFooter className="gap-2 sm:gap-2">
        <Button variant="outline" onClick={onClose}>
          닫기
        </Button>
        <Button variant="destructive" onClick={() => setStep('reject')}>
          변경 거절
        </Button>
        <Button onClick={() => setStep('approve')}>변경 승인</Button>
      </DialogFooter>
    </>
  );
}
