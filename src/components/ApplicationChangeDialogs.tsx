'use client';

import { CheckCircle, MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState, useTransition } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import {
  CONFIRM_DIALOG_CONTENT_CLASS,
  ConfirmParticipationBody,
} from '@/components/ConfirmParticipationBody';
import {
  cancelConfirmedApplicationAction,
  cancelPendingApplicationAction,
  requestScheduleChangeAction,
  updateConfirmationAnswersAction,
  updatePendingApplicationAction,
} from '@/lib/actions/application-changes';
import { confirmParticipationAction } from '@/lib/actions/applications';
import {
  APPLICATION_LEAD_DAYS,
  applicationFloorNotice,
  applicationHeadcountLimit,
  canEditConfirmationAnswers,
  canSelfServiceByDate,
  earliestApplicableDate,
  extraAnswerDrafts,
  isApplicableDate,
  isConfirmDeadlinePassed,
  resolveExtraAnswerViews,
  SCHEDULE_CHANGE_LIMIT,
  SELF_SERVICE_CUTOFF_DAYS,
  selfServiceActions,
  toExtraApplicationAnswers,
  validateExtraApplicationAnswers,
  validateVisitDateInWindow,
  visitDateLabelNote,
  visitWindowFromDate,
  visitWindowNotice,
  type Application,
  type ApplicationChangeSummary,
  type ApplicationFieldConfig,
  type CampaignType,
  type ExtraAnswerDrafts,
  type ExtraApplicationAnswer,
  type ExtraApplicationField,
  type Theme,
  type VisitWindow,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';

import { ExtraAnswerFields } from './ExtraAnswerFields';
import { HeadcountPicker } from './HeadcountPicker';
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
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Textarea } from './ui/textarea';
import { cn } from './ui/utils';
import { VisitTimePicker } from './VisitTimePicker';

// 한 번에 하나만 열리는 창들이라 상태를 판별 유니온 하나로 묶는다. 목록과
// 상세가 같은 규칙(특히 3일 분기)을 쓰도록 버튼도 여기서 함께 그린다.
export type ChangeDialogState =
  | { kind: 'edit'; target: PendingApplicationEditTarget }
  | { kind: 'cancelPending'; target: CancelPendingTarget }
  | { kind: 'confirmParticipation'; target: ConfirmParticipationTarget }
  | { kind: 'editConfirmation'; target: ConfirmParticipationTarget }
  | { kind: 'scheduleChange'; target: ScheduleChangeTarget }
  | { kind: 'cancelConfirmed'; target: { applicationId: string; campaignTitle: string } }
  | { kind: 'blocked'; target: SelfServiceClosedTarget };

export interface CancelPendingTarget {
  applicationId: string;
  // 임박 건이면 취소 창이 「같은 일정으로는 재신청할 수 없다」를 경고해야 한다.
  visitDate: string;
  fields: ApplicationFieldConfig;
}

export interface SelfServiceClosedTarget {
  applicationId: string;
  // edit = 검토 대기 수정. 날짜 하한(오늘 + 4일) 안으로 들어온 건이 여기로 온다.
  // confirm = 참여 확정 기한(이용일 3일 전 23:59)이 지난 선정 건.
  kind: 'schedule' | 'cancel' | 'edit' | 'confirm';
  // 안내 문구가 무슨 날짜를 가리키는지 밝히려면 라벨이 필요하다.
  fields: ApplicationFieldConfig;
}

export function ApplicationChangeDialogs({
  state,
  onClose,
}: {
  state: ChangeDialogState | null;
  onClose: () => void;
}) {
  return (
    <>
      <EditPendingApplicationDialog
        target={state?.kind === 'edit' ? state.target : null}
        onClose={onClose}
      />
      <CancelPendingApplicationDialog
        target={state?.kind === 'cancelPending' ? state.target : null}
        onClose={onClose}
      />
      <ConfirmParticipationDialog
        target={state?.kind === 'confirmParticipation' ? state.target : null}
        onClose={onClose}
      />
      <EditConfirmationAnswersDialog
        target={state?.kind === 'editConfirmation' ? state.target : null}
        onClose={onClose}
      />
      <RequestScheduleChangeDialog
        target={state?.kind === 'scheduleChange' ? state.target : null}
        onClose={onClose}
      />
      <CancelConfirmedApplicationDialog
        target={state?.kind === 'cancelConfirmed' ? state.target : null}
        onClose={onClose}
      />
      <SelfServiceClosedDialog
        target={state?.kind === 'blocked' ? state.target : null}
        onClose={onClose}
      />
    </>
  );
}

// 진행 상태에 따라 본인이 할 수 있는 일을 버튼으로 그린다. 일정일이 3일 이내로
// 남았으면 버튼은 그대로 두되 누를 때 1:1 문의 안내 창을 띄운다 — 버튼을 숨기면
// "왜 못 하지"를 알 수 없다.
export function SelfServiceButtons({
  application,
  campaignTitle,
  campaignType,
  theme,
  collectsApplicantTime,
  visitWindow,
  baseHeadcount,
  storeUrl,
  fields,
  changeSummary,
  phone,
  extraApplicationFields,
  extraAnswers,
  extraConfirmationFields,
  confirmationAnswers,
  locale,
  onOpen,
  className,
}: {
  application: Application;
  campaignTitle: string;
  // 어떤 동작이 열려 있는지가 흐름마다 다르다 — 기자단은 참여 확정 즉시 리턴
  // 대기라 그 상태가 곧 "확정 이후" 구간이다.
  campaignType: CampaignType;
  // 숙소 체험단만 이용 희망일 라벨에 「(체크인 기준)」이 붙는다(visitDateLabelNote).
  theme: Theme;
  collectsApplicantTime: boolean;
  // 수정·일정 변경 창의 달력이 신청 폼과 같은 제약을 건다.
  visitWindow: VisitWindow;
  // 수정 창의 인원 셀렉트가 신청 폼과 같은 제약을 건다 — 캠페인이 정한 기준인원과
  // 초과 인원 예약처. 인원을 받지 않는 캠페인(기자단)은 null/undefined.
  baseHeadcount: number | null;
  storeUrl?: string;
  // 캠페인 타입별 라벨·인원 수집 여부 (applicationFieldConfig).
  fields: ApplicationFieldConfig;
  changeSummary: ApplicationChangeSummary;
  phone: string;
  // 수정 창이 추가 질문을 다시 그리는 데 필요한 정의·답변·로케일.
  extraApplicationFields: readonly ExtraApplicationField[];
  extraAnswers: readonly ExtraApplicationAnswer[];
  // 확정 창이 그릴 정의와, 확정 후 수정 창이 초안을 복원할 답변.
  extraConfirmationFields: readonly ExtraApplicationField[];
  confirmationAnswers: readonly ExtraApplicationAnswer[];
  locale: Locale;
  onOpen: (state: ChangeDialogState) => void;
  className?: string;
}) {
  // **빈 배열이어도 조기 return 하지 않는다.** 아래 1:1 문의 버튼이 이 안에 있어서,
  // 이전처럼 여기서 빠져나가면 규격 밖 사정을 알릴 자리가 통째로 사라진다 — 임박
  // 건을 문의로 흘려보내는 게 이 기능의 전제인데 정작 진입점이 없어진다.
  const actions = selfServiceActions(application.status, campaignType);

  // 관리자가 확정 정보 재제출을 요청한 상태. 상태는 `확정정보 검토중`에 머물러
  // 있으므로(모집 정원·확정 사실 유지) 하위 상태로만 알 수 있다.
  const needsResubmit =
    application.status === 'confirmation_review' &&
    application.confirmationReviewStatus === 'rejected';

  // 왼쪽 대표 자리를 차지하는 동작. 확정 정보를 정의하지 않은 캠페인은 재제출이
  // 있을 수 없으므로(검토 단계 자체를 건너뛴다) 정의 유무까지 함께 본다.
  const leadAction: 'confirm' | 'resubmit' | null = actions.includes('confirm')
    ? 'confirm'
    : needsResubmit && extraConfirmationFields.length > 0
      ? 'resubmit'
      : null;

  const withinWindow = canSelfServiceByDate(application.visitDate);
  // 참여 확정 기한은 체험 흐름에만 걸린다(isConfirmDeadlinePassed). 기한이 지나도 버튼은
  // 남기고 누르면 1:1 문의 안내를 띄운다 — 변경·취소 버튼과 같은 패턴이다.
  const confirmClosed = isConfirmDeadlinePassed(campaignType, application.visitDate);
  const pendingChange = changeSummary.pendingScheduleChange;
  const quotaUsed = changeSummary.approvedScheduleChanges >= SCHEDULE_CHANGE_LIMIT;
  // 일정 변경을 아예 받지 않는 타입에서는 사유 문구도 띄우지 않는다 — 없는 버튼을
  // 두고 "1회만 신청할 수 있습니다"라고 하면 무슨 말인지 알 수 없다.
  const scheduleBlockedNote = !fields.allowsScheduleChange
    ? null
    : pendingChange
      ? '업체 측 확인 중입니다.'
      : quotaUsed
        ? `일정 변경은 캠페인당 ${SCHEDULE_CHANGE_LIMIT}회만 신청할 수 있습니다.`
        : null;

  // 확정 창과 확정 정보 수정 창이 같은 타깃을 쓴다 — 보여주는 값이 같고 제출 액션만 다르다.
  const confirmTarget: ConfirmParticipationTarget = {
    applicationId: application.id,
    campaignTitle,
    visitDate: application.visitDate,
    applicantTime: application.applicantTime,
    fields,
    confirmationFields: extraConfirmationFields,
    confirmationAnswers: confirmationAnswers,
    locale,
  };

  return (
    <div className={className}>
      {/* 「지금 할 일」 한 자리. 성격이 다른 동작(다음 단계로 나아감)이라 변경·취소
          묶음과 떨어뜨려 왼쪽에 두고, 색도 기존 상세 화면과 같은 파란색을 유지한다.
          참여 확정과 확정 정보 재제출은 **같은 자리를 쓴다** — 둘 다 "다음 단계로
          가려면 눌러야 하는 버튼"이고, 상태가 배타적이라(selected / 재제출 요청받은
          confirmation_review) 동시에 뜨지 않는다. 재제출만 오른쪽 보조 묶음에 두면
          정작 급한 건이 [일정 변경]·[참여 취소] 사이에 묻힌다. */}
      {leadAction && (
        <Button
          size="sm"
          className="mr-auto bg-blue-600 hover:bg-blue-700"
          onClick={() =>
            onOpen(
              leadAction === 'resubmit'
                ? { kind: 'editConfirmation', target: confirmTarget }
                : confirmClosed
                  ? {
                      kind: 'blocked',
                      target: { applicationId: application.id, kind: 'confirm', fields },
                    }
                  : { kind: 'confirmParticipation', target: confirmTarget },
            )
          }
        >
          <CheckCircle className="mr-1 h-4 w-4" />
          {leadAction === 'confirm' ? '참여 확정' : '확정 정보 재제출'}
        </Button>
      )}
      {scheduleBlockedNote && (
        <p
          className={cn('text-muted-foreground self-center text-sm', {
            'mr-auto': !leadAction,
          })}
        >
          {scheduleBlockedNote}
        </p>
      )}
      {/* 규격 밖의 사정은 결국 문의로 온다. 안내 문구 안에 버튼을 끼워 넣는 대신
          여기 한 자리를 고정해 둔다 — 문의 화면에서 이 지원내역이 자동 선택된다.
          본인이 처리하는 동작이 아니라 도움 요청이라 ghost로 낮춰 둔다. */}
      <Button asChild variant="ghost" size="sm">
        <Link href={`/support/inquiry?about=${application.id}`}>
          <MessageSquare className="mr-1 h-4 w-4" />
          1:1 문의
        </Link>
      </Button>
      {actions.includes('edit') && (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            onOpen(
              isApplicableDate(application.visitDate)
                ? {
                    kind: 'edit',
                    target: {
                      applicationId: application.id,
                      campaignTitle,
                      visitDateNote: visitDateLabelNote(campaignType, theme) ?? undefined,
                      collectsApplicantTime,
                      visitWindow,
                      campaignType,
                      baseHeadcount,
                      storeUrl,
                      fields,
                      visitDate: application.visitDate,
                      applicantTime: application.applicantTime,
                      numAdults: application.numAdults,
                      numChildren: application.numChildren,
                      phone,
                      extraApplicationFields,
                      extraAnswers,
                      locale,
                    },
                  }
                : {
                    kind: 'blocked',
                    target: { applicationId: application.id, kind: 'edit', fields },
                  },
            )
          }
        >
          수정
        </Button>
      )}
      {actions.includes('cancel') && (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            onOpen({
              kind: 'cancelPending',
              target: { applicationId: application.id, visitDate: application.visitDate, fields },
            })
          }
        >
          신청 취소
        </Button>
      )}
      {/* 변경할 날짜의 이름이 타입마다 다르다 — 체험단은 이용일, 기자단은 컨텐츠
          발행 가능일(fields.visitDateLabel). 일정 변경 자체를 받지 않는 타입이면
          버튼을 감추고 규격 밖 사정은 위의 1:1 문의로 받는다. */}
      {actions.includes('schedule_change') && fields.allowsScheduleChange && (
        <Button
          variant="outline"
          size="sm"
          disabled={scheduleBlockedNote !== null}
          onClick={() =>
            onOpen(
              withinWindow
                ? {
                    kind: 'scheduleChange',
                    target: {
                      applicationId: application.id,
                      campaignTitle,
                      collectsApplicantTime,
                      visitWindow,
                      visitDate: application.visitDate,
                      applicantTime: application.applicantTime,
                      fields,
                    },
                  }
                : {
                    kind: 'blocked',
                    target: { applicationId: application.id, kind: 'schedule', fields },
                  },
            )
          }
        >
          {fields.visitDateShortLabel} 변경
        </Button>
      )}
      {/* 검토 중(confirmation_review)에만 열린다 — 승인되면 그 값으로 실제 예약이 걸려
          있어 잠근다(canEditConfirmationAnswers). 3일 컷오프는 걸지 않는다: 그 보호는 업체
          일정을 흔드는 동작(일정 변경·참여 취소)에 대한 것이다. */}
      {/* 재제출 요청을 받은 건은 위 대표 자리가 가져가므로 여기서는 빼야 한다 —
          안 그러면 같은 창을 여는 버튼이 한 줄에 둘이 된다. */}
      {extraConfirmationFields.length > 0 &&
        !needsResubmit &&
        canEditConfirmationAnswers(application.status, 'influencer') && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpen({ kind: 'editConfirmation', target: confirmTarget })}
          >
            확정 정보 수정
          </Button>
        )}
      {actions.includes('participation_cancel') && (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            onOpen(
              withinWindow
                ? {
                    kind: 'cancelConfirmed',
                    target: { applicationId: application.id, campaignTitle },
                  }
                : {
                    kind: 'blocked',
                    target: { applicationId: application.id, kind: 'cancel', fields },
                  },
            )
          }
        >
          참여 취소
        </Button>
      )}
    </div>
  );
}

// 검토 대기 신청의 수정 창이 다루는 값. 소셜 채널·동의 항목은 여기 없다 —
// 채널은 심사 근거라 신청 당시 상태를 보존하고, 동의는 이미 받았다.
interface EditFormValues {
  visitDate: string;
  applicantTime: string;
  numAdults: number;
  numChildren: number;
}

export interface PendingApplicationEditTarget {
  applicationId: string;
  campaignTitle: string;
  // 신청 폼과 같은 괄호 설명. 없으면 undefined — 라벨만 그린다.
  visitDateNote?: string;
  collectsApplicantTime: boolean;
  // 캠페인이 정한 이용 가능 기간·불가일. 신청 폼과 같은 제약을 걸지 않으면
  // "신청은 막히는데 수정으로는 통과"하는 구멍이 생긴다.
  visitWindow: VisitWindow;
  // 캠페인 타입별 라벨·인원 수집 여부. 신청 폼과 같은 근거(applicationFieldConfig)를
  // 써야 한다 — 여기서 갈리면 폼은 통과했는데 저장이 거절된다.
  fields: ApplicationFieldConfig;
  // 인원 상한 계산에 필요한 캠페인 쪽 값. 상한은 기준인원이지만, 관리자가 나중에
  // 기준인원을 줄였으면 **이미 저장된 인원**이 그 건의 상한이다(줄이는 건 되고 늘리는
  // 건 안 된다 — applicationHeadcountLimit). 서버도 같은 규칙으로 재검증한다.
  campaignType: CampaignType;
  baseHeadcount: number | null;
  storeUrl?: string;
  visitDate: string;
  applicantTime?: string;
  numAdults: number;
  numChildren: number;
  phone: string;
  // 캠페인이 정의한 추가 질문과 현재 답변. 수정 창이 같은 필드를 다시 그려야 하므로
  // 정의(라벨·선택지·필수 여부)와 저장된 답변이 함께 필요하다.
  extraApplicationFields: readonly ExtraApplicationField[];
  extraAnswers: readonly ExtraApplicationAnswer[];
  // 라벨·선택지 해석 기준. 신청 폼과 같은 활성 로케일을 써야 문구가 일치한다.
  locale: Locale;
}

// 검토 대기 신청 내용 수정. 신청 폼과 같은 규칙을 건다 — 달력 하한은 오늘 + 4일
// (earliestApplicableDate)이고, 저장된 날짜가 이미 그 안이면 이 창 대신 1:1 문의
// 안내 창이 뜬다(SelfServiceButtons).
export function EditPendingApplicationDialog({
  target,
  onClose,
}: {
  target: PendingApplicationEditTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        {target && <EditPendingApplicationForm target={target} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function EditPendingApplicationForm({
  target,
  onClose,
}: {
  target: PendingApplicationEditTarget;
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  // 저장 직전 재확인 — 회의 요청대로 확인 창을 한 번 더 띄운다.
  const [confirming, setConfirming] = useState<EditFormValues | null>(null);

  const {
    control,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<EditFormValues>({
    defaultValues: {
      visitDate: target.visitDate,
      applicantTime: target.applicantTime ?? '',
      numAdults: target.numAdults,
      numChildren: target.numChildren,
    },
  });

  // 인원 셀렉트 범위. 기준인원이 나중에 줄었으면 저장값이 그 건의 상한이 된다 —
  // 날짜만 고치러 들어온 사람이 인원 때문에 막히지 않게(서버도 같은 판정).
  const headcountLimit = applicationHeadcountLimit(target, target.numAdults + target.numChildren);
  const numAdults = useWatch({ control, name: 'numAdults' });
  const numChildren = useWatch({ control, name: 'numChildren' });

  // 신청 폼과 같은 규칙 — 연락처는 표시 전용이고 등록·변경은 「내 정보」에서만 한다.
  const hasSavedPhone = Boolean(target.phone);

  // 신청 폼과 같은 하한(오늘 + 4일). 오늘은 고를 수 없으므로 시간에는 하한이 없다.
  const earliest = earliestApplicableDate();

  // 추가 질문 답변. 신청 폼과 같은 초안 구조를 쓰고 같은 컴포넌트로 그린다 — 두 폼이
  // 각자 그리면 검증 규칙과 마크업이 갈라진다.
  const [extraDrafts, setExtraDrafts] = useState<ExtraAnswerDrafts>(() =>
    extraAnswerDrafts(target.extraApplicationFields, target.extraAnswers),
  );
  const [extraError, setExtraError] = useState<string | null>(null);

  const save = (values: EditFormValues) => {
    setServerError(null);
    startTransition(async () => {
      const result = await updatePendingApplicationAction({
        applicationId: target.applicationId,
        visitDate: values.visitDate,
        applicantTime: target.collectsApplicantTime ? values.applicantTime : undefined,
        numAdults: values.numAdults,
        numChildren: values.numChildren,
        extraAnswers: toExtraApplicationAnswers(target.extraApplicationFields, extraDrafts),
      });
      if (!result.ok) {
        setConfirming(null);
        setServerError(result.error);
        return;
      }
      toast.success('신청 내용을 수정했습니다.');
      onClose();
    });
  };

  if (confirming) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>이 내용으로 수정하시겠어요?</DialogTitle>
          <DialogDescription>{target.campaignTitle}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[6rem_1fr] gap-y-2 text-sm">
          <dt className="text-muted-foreground">{target.fields.visitDateLabel}</dt>
          <dd className="font-medium">
            {confirming.visitDate}
            {target.collectsApplicantTime && confirming.applicantTime
              ? ` ${confirming.applicantTime}`
              : ''}
          </dd>
          {target.fields.collectsHeadcount && (
            <>
              <dt className="text-muted-foreground">인원</dt>
              <dd className="font-medium">
                성인 {confirming.numAdults}명 · 소아 {confirming.numChildren}명
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">연락처</dt>
          <dd className="font-medium">{target.phone || '미등록'}</dd>
          {/* 추가 질문 답변도 확인 단계에 싣는다 — 저장 전 마지막 확인이라 일부만
              보여주면 "무엇이 저장되는지"가 흐려진다. 미응답은 그리지 않는다. */}
          {resolveExtraAnswerViews(
            target.extraApplicationFields,
            toExtraApplicationAnswers(target.extraApplicationFields, extraDrafts),
            (v) => pickLocale(target.locale, v),
          )
            .filter((a) => a.value)
            .map((a) => (
              <Fragment key={a.fieldId}>
                <dt className="text-muted-foreground">{a.label}</dt>
                <dd className="font-medium whitespace-pre-wrap">{a.value}</dd>
              </Fragment>
            ))}
        </dl>
        {serverError && <p className="text-destructive text-sm">{serverError}</p>}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setConfirming(null)} disabled={pending}>
            닫기
          </Button>
          <Button onClick={() => save(confirming)} disabled={pending}>
            {pending ? '저장 중...' : '저장하기'}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form
      onSubmit={handleSubmit((values) => {
        // 추가 질문은 RHF 밖이라 rules를 쓸 수 없다 — 확인 단계로 넘기기 전에 여기서
        // 검증하고, 서버가 같은 함수로 다시 본다.
        const answerError = validateExtraApplicationAnswers(
          target.extraApplicationFields,
          extraDrafts,
          (f) => pickLocale(target.locale, f.label),
        );
        setExtraError(answerError);
        if (answerError) return;
        setConfirming(values);
      })}
    >
      <DialogHeader>
        <DialogTitle>신청 내용 수정</DialogTitle>
        <DialogDescription>검토 전이라 자유롭게 수정할 수 있습니다.</DialogDescription>
      </DialogHeader>

      <div className="space-y-4 py-4">
        <div className={target.collectsApplicantTime ? 'grid gap-4 sm:grid-cols-2' : 'space-y-2'}>
          <div className="space-y-2">
            <Label htmlFor="edit-visitDate">
              {target.visitDateNote
                ? `${target.fields.visitDateLabel} ${target.visitDateNote}`
                : target.fields.visitDateLabel}{' '}
              *
            </Label>
            <Controller
              name="visitDate"
              control={control}
              rules={{
                required: `${target.fields.visitDateLabel}을 선택해주세요`,
                validate: (v) =>
                  v < earliestApplicableDate()
                    ? `${target.fields.visitDateLabel}은 ${earliestApplicableDate()} 이후로 선택해주세요`
                    : (validateVisitDateInWindow(
                        v,
                        target.visitWindow,
                        target.fields.visitDateLabel,
                      ) ?? true),
              }}
              render={({ field }) => (
                <DatePicker
                  id="edit-visitDate"
                  value={field.value}
                  onChange={field.onChange}
                  placeholder={`${target.fields.visitDateLabel} 선택`}
                  fromDate={visitWindowFromDate(target.visitWindow, earliest)}
                  toDate={target.visitWindow.endAt}
                  disabledDates={target.visitWindow.blockedDates}
                  aria-invalid={Boolean(errors.visitDate)}
                />
              )}
            />
            <p className="text-muted-foreground text-xs">{applicationFloorNotice()}</p>
            {visitWindowNotice(target.visitWindow) && (
              <p className="text-muted-foreground text-xs">
                {visitWindowNotice(target.visitWindow)}
              </p>
            )}
            {errors.visitDate && (
              <p className="text-destructive text-sm">{errors.visitDate.message}</p>
            )}
          </div>

          {target.collectsApplicantTime && (
            <div className="space-y-2">
              <Label htmlFor="edit-applicantTime">이용 시간 *</Label>
              <Controller
                name="applicantTime"
                control={control}
                rules={{ required: '이용 시간을 선택해주세요' }}
                render={({ field }) => (
                  <VisitTimePicker
                    id="edit-applicantTime"
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
              {errors.applicantTime && (
                <p className="text-destructive text-sm">{errors.applicantTime.message}</p>
              )}
            </div>
          )}
        </div>

        {/* 인원을 받지 않는 타입(기자단)은 필드를 그리지 않는다. 기본값이 0/0이라
            제출 payload도 그대로 0으로 나간다 — 신청 폼과 달리 덮어쓸 필요가 없다. */}
        {target.fields.collectsHeadcount && (
          <HeadcountPicker
            idPrefix="edit-"
            limit={headcountLimit}
            storeUrl={target.storeUrl}
            numAdults={numAdults}
            numChildren={numChildren}
            onChange={(next) => {
              setValue('numAdults', next.numAdults, { shouldDirty: true });
              setValue('numChildren', next.numChildren, { shouldDirty: true });
            }}
          />
        )}

        <div className="space-y-2">
          <Label htmlFor="edit-phone">연락처 *</Label>
          {/* 표시 전용 — 신청 폼과 같은 규칙이다. 연락처 등록·변경은 휴대폰 인증을 거치는
              「내 정보」가 유일한 통로이고, 서버도 폼 값을 받지 않는다. */}
          <Input
            id="edit-phone"
            type="tel"
            value={target.phone}
            placeholder="미등록"
            readOnly
            className="bg-muted/50"
          />
          <p className="text-muted-foreground text-xs">
            번호를 {hasSavedPhone ? '바꾸려면' : '등록하려면'}{' '}
            <Link href="/me/profile" className="underline">
              내 정보
            </Link>
            에서 휴대폰 인증 후 {hasSavedPhone ? '변경' : '등록'}해주세요.
          </p>
        </div>

        {/* 캠페인이 정의한 추가 질문 — 신청 폼과 같은 컴포넌트로 그린다. */}
        {target.extraApplicationFields.length > 0 && (
          <div className="space-y-2 border-t pt-4">
            <ExtraAnswerFields
              fields={target.extraApplicationFields}
              drafts={extraDrafts}
              onChange={(next) => {
                setExtraDrafts(next);
                if (extraError) setExtraError(null);
              }}
              locale={target.locale}
              disabled={pending}
              idPrefix="edit-extra"
            />
            {extraError && <p className="text-destructive text-sm">{extraError}</p>}
          </div>
        )}

        {serverError && <p className="text-destructive text-sm">{serverError}</p>}
      </div>

      <DialogFooter className="gap-2 sm:gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          닫기
        </Button>
        <Button type="submit">수정 내용 저장</Button>
      </DialogFooter>
    </form>
  );
}

// 참여 확정. 캠페인이 확정 정보를 정의해 두었으면 그 폼이 여기 뜨고, **입력해야
// 확정이 완료된다**. 정의가 없으면 예전처럼 안내와 버튼만 있는 확인 창이다.
//
// 확인 2단계를 두지 않는다 — 이 창 자체가 이미 재확인 창이고(확정은 되돌리기가
// 번거롭다), 확정 정보는 방금 처음 쓴 값이라 "이전 값"을 되짚어 보여줄 것이 없다.
export function ConfirmParticipationDialog({
  target,
  onClose,
}: {
  target: ConfirmParticipationTarget | null;
  onClose: () => void;
}) {
  return (
    <ConfirmationAnswersDialog
      key={target?.applicationId ?? 'none'}
      mode="confirm"
      target={target}
      onClose={onClose}
      submit={(applicationId, confirmationAnswers) =>
        confirmParticipationAction({ applicationId, confirmationAnswers })
      }
      successMessage="참여를 확정했습니다."
    />
  );
}

// 확정 후 본인이 값을 고치는 창. 제출 액션만 다르고 화면은 같다.
export function EditConfirmationAnswersDialog({
  target,
  onClose,
}: {
  target: ConfirmParticipationTarget | null;
  onClose: () => void;
}) {
  return (
    <ConfirmationAnswersDialog
      key={target?.applicationId ?? 'none'}
      mode="edit"
      target={target}
      onClose={onClose}
      submit={(applicationId, confirmationAnswers) =>
        updateConfirmationAnswersAction({ applicationId, confirmationAnswers })
      }
      successMessage="확정 정보를 저장했습니다."
    />
  );
}

// 두 창의 공통 본체. **key로 리마운트시켜** 초안을 target에서 새로 만든다 —
// 다이얼로그가 항상 마운트된 채 target만 바뀌는 구조라(디스패처 참고) useState
// 초기화만으로는 이전 지원건의 입력이 남는다.
function ConfirmationAnswersDialog({
  mode,
  target,
  onClose,
  submit,
  successMessage,
}: {
  mode: 'confirm' | 'edit';
  target: ConfirmParticipationTarget | null;
  onClose: () => void;
  submit: (
    applicationId: string,
    answers: ExtraApplicationAnswer[],
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  successMessage: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ExtraAnswerDrafts>(() =>
    extraAnswerDrafts(target?.confirmationFields ?? [], target?.confirmationAnswers ?? []),
  );

  const run = () => {
    if (!target) return;
    setError(null);
    // 서버도 같은 함수로 다시 검증한다 — 여기서 막는 건 왕복을 아끼기 위한 것.
    const invalid = validateExtraApplicationAnswers(target.confirmationFields, drafts, (f) =>
      pickLocale(target.locale, f.label),
    );
    if (invalid) {
      setError(invalid);
      return;
    }
    startTransition(async () => {
      const result = await submit(
        target.applicationId,
        toExtraApplicationAnswers(target.confirmationFields, drafts),
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(successMessage);
      onClose();
    });
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={CONFIRM_DIALOG_CONTENT_CLASS}>
        {target && (
          <>
            <DialogHeader className="shrink-0 border-b p-6 pr-12 text-left">
              <DialogTitle>
                {mode === 'confirm' ? '참여를 확정하시겠어요?' : '확정 정보 수정'}
              </DialogTitle>
              <DialogDescription>
                {target.campaignTitle} · {target.fields.visitDateShortLabel} {target.visitDate}
                {target.applicantTime ? ` ${target.applicantTime}` : ''}
              </DialogDescription>
            </DialogHeader>
            <ConfirmParticipationBody
              mode={mode}
              fields={target.fields}
              confirmationFields={target.confirmationFields}
              drafts={drafts}
              onChangeDrafts={(next: ExtraAnswerDrafts) => {
                setDrafts(next);
                setError(null);
              }}
              locale={target.locale}
              applicationId={target.applicationId}
              pending={pending}
              error={error}
            />
            <DialogFooter className="shrink-0 gap-2 border-t p-6 sm:gap-2">
              <Button variant="outline" onClick={onClose} disabled={pending}>
                닫기
              </Button>
              <Button onClick={run} disabled={pending}>
                {pending
                  ? mode === 'confirm'
                    ? '확정 중...'
                    : '저장 중...'
                  : mode === 'confirm'
                    ? '참여 확정하기'
                    : '저장'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// 확정 창 전용 타깃. 일정 변경 창과 **공유하지 않는다** — 확정 창만 쓰는 셋
// (confirmationFields·confirmationAnswers·locale)을 일정 변경이 끌고 다니게 되고,
// 더 중요하게는 두 kind가 같은 타입이면 디스패처에서 잘못 넘겨도 타입 검사가 통과한다.
export interface ConfirmParticipationTarget {
  applicationId: string;
  campaignTitle: string;
  visitDate: string;
  applicantTime?: string;
  fields: ApplicationFieldConfig;
  confirmationFields: readonly ExtraApplicationField[];
  // 수정 창이 초안을 복원할 때 쓴다. 확정 창에서는 보통 빈 배열이다.
  confirmationAnswers: readonly ExtraApplicationAnswer[];
  locale: Locale;
}

export interface ScheduleChangeTarget {
  applicationId: string;
  campaignTitle: string;
  collectsApplicantTime: boolean;
  // 신청 폼과 같은 제약 — 변경으로 우회할 수 있으면 제약이 아니다.
  visitWindow: VisitWindow;
  visitDate: string;
  applicantTime?: string;
  // 폼 제목·입력 라벨이 전부 이 날짜의 이름에 걸린다 — 체험단 「이용일」,
  // 기자단 「컨텐츠 발행 가능일」.
  fields: ApplicationFieldConfig;
}

interface ScheduleChangeFormValues {
  visitDate: string;
  applicantTime: string;
  reason: string;
}

// 고른 일정이 지금과 같은지. 시간을 받는 캠페인이면 날짜가 같아도 시간만 바꾸는
// 요청은 유효하므로 둘 다 같을 때만 "변경 없음"이다.
function isSameSchedule(
  target: ScheduleChangeTarget,
  visitDate: string,
  applicantTime: string,
): boolean {
  if (visitDate !== target.visitDate) return false;
  if (!target.collectsApplicantTime) return true;
  return applicantTime === (target.applicantTime ?? '');
}

// 선정 이후 일정 변경 신청. 누른 즉시 확정되는 게 아니라 요청이 접수되는 것이라
// 버튼을 [변경 신청하기]로 둔다. 새로 고르는 날짜에도 3일 하한을 건다.
export function RequestScheduleChangeDialog({
  target,
  onClose,
}: {
  target: ScheduleChangeTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        {target && <RequestScheduleChangeForm target={target} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function RequestScheduleChangeForm({
  target,
  onClose,
}: {
  target: ScheduleChangeTarget;
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  // 새 날짜 하한은 신규 신청과 같다(오늘 + 4일). 창을 열 수 있는지는 현재 일정의
  // 3일 기준(canSelfServiceByDate)이 따로 정한다.
  const earliest = earliestApplicableDate();

  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ScheduleChangeFormValues>({
    // 현재 이용일을 기본값으로 채운다 — 대부분 며칠만 옮기는 요청이라 빈 달력에서
    // 처음부터 찾는 것보다 지금 날짜에서 출발하는 편이 빠르다. 현재 일정이 하한
    // 바로 앞(오늘 + 3일)이면 기본값이 하한 밖이지만, 어차피 다른 날로 옮기러 온
    // 창이라 제출 검증이 잡는다.
    defaultValues: {
      visitDate: target.visitDate,
      applicantTime: target.applicantTime ?? '',
      reason: '',
    },
  });

  const submit = (values: ScheduleChangeFormValues) => {
    setServerError(null);
    startTransition(async () => {
      const result = await requestScheduleChangeAction({
        applicationId: target.applicationId,
        visitDate: values.visitDate,
        applicantTime: target.collectsApplicantTime ? values.applicantTime : undefined,
        reason: values.reason,
      });
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      toast.success('일정 변경을 신청했습니다.', {
        description: '업체 측 확인 후 안내드립니다.',
      });
      onClose();
    });
  };

  return (
    <form onSubmit={handleSubmit(submit)}>
      <DialogHeader>
        <DialogTitle>{target.fields.visitDateShortLabel} 변경 신청</DialogTitle>
        <DialogDescription>
          {target.campaignTitle} · 현재 {target.fields.visitDateShortLabel} {target.visitDate}
          {target.applicantTime ? ` ${target.applicantTime}` : ''}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 py-4">
        <div className={target.collectsApplicantTime ? 'grid gap-4 sm:grid-cols-2' : 'space-y-2'}>
          <div className="space-y-2">
            <Label htmlFor="change-visitDate">변경할 {target.fields.visitDateShortLabel} *</Label>
            <Controller
              name="visitDate"
              control={control}
              rules={{
                required: `변경할 ${target.fields.visitDateShortLabel}을 선택해주세요`,
                validate: (v, values) => {
                  if (v < earliestApplicableDate()) {
                    return `${earliestApplicableDate()} 이후로 선택해주세요`;
                  }
                  const windowError = validateVisitDateInWindow(
                    v,
                    target.visitWindow,
                    target.fields.visitDateShortLabel,
                  );
                  if (windowError) return windowError;
                  // 기본값이 현재 일정이라 그대로 제출될 수 있다. 바뀐 게 없는
                  // 요청은 업체에 확인을 돌릴 이유도, 1회를 쓸 이유도 없다.
                  return isSameSchedule(target, v, values.applicantTime)
                    ? '현재와 다른 일정을 선택해주세요'
                    : true;
                },
              }}
              render={({ field }) => (
                <DatePicker
                  id="change-visitDate"
                  value={field.value}
                  onChange={field.onChange}
                  placeholder={`변경할 ${target.fields.visitDateShortLabel} 선택`}
                  // 신청 하한과 이용 가능 기간 중 늦은 쪽이 하한이다.
                  fromDate={visitWindowFromDate(target.visitWindow, earliest)}
                  toDate={target.visitWindow.endAt}
                  disabledDates={target.visitWindow.blockedDates}
                  aria-invalid={Boolean(errors.visitDate)}
                />
              )}
            />
            <p className="text-muted-foreground text-xs">{applicationFloorNotice()}</p>
            {visitWindowNotice(target.visitWindow) && (
              <p className="text-muted-foreground text-xs">
                {visitWindowNotice(target.visitWindow)}
              </p>
            )}
            {errors.visitDate && (
              <p className="text-destructive text-sm">{errors.visitDate.message}</p>
            )}
          </div>

          {target.collectsApplicantTime && (
            <div className="space-y-2">
              <Label htmlFor="change-applicantTime">이용 시간 *</Label>
              <Controller
                name="applicantTime"
                control={control}
                // 시간만 바꿔도 "변경 없음" 판정이 달라지므로 이용일 검사를 다시 돌린다.
                rules={{ required: '이용 시간을 선택해주세요', deps: ['visitDate'] }}
                render={({ field }) => (
                  // 변경할 날짜는 항상 3일 뒤 이후라 오늘일 수 없다 → 시간 하한 없음.
                  <VisitTimePicker
                    id="change-applicantTime"
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
              {errors.applicantTime && (
                <p className="text-destructive text-sm">{errors.applicantTime.message}</p>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="change-reason">변경 사유 *</Label>
          <Textarea
            id="change-reason"
            rows={3}
            placeholder="일정을 변경해야 하는 이유를 알려주세요."
            {...register('reason', { required: '변경 사유를 입력해주세요' })}
          />
          {errors.reason && <p className="text-destructive text-sm">{errors.reason.message}</p>}
        </div>

        <ul className="text-muted-foreground space-y-1 border-t pt-3 text-sm">
          <li>· 일정 변경은 캠페인당 1회만 신청할 수 있습니다.</li>
          <li>· 신청하신 일정은 업체 측 확인 후 확정되며, 영업일 기준 1~2일 소요됩니다.</li>
          <li>· 업체 상황에 따라 요청하신 날짜로 변경이 불가할 수 있습니다.</li>
          <li>· 결과는 마이페이지 또는 알림톡으로 확인하실 수 있습니다.</li>
        </ul>

        {serverError && <p className="text-destructive text-sm">{serverError}</p>}
      </div>

      <DialogFooter className="gap-2 sm:gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
          닫기
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? '신청 중...' : '변경 신청하기'}
        </Button>
      </DialogFooter>
    </form>
  );
}

// 선정 이후 참여 취소. 승인 없이 즉시 확정되고 되돌릴 수 없어서, 그 사실을
// 주의사항 첫 줄에 둔다. 매너 온도는 인플루언서에게 노출하지 않는 값이라
// 숫자 없이 "불이익이 될 수 있습니다" 로만 안내한다.
export function CancelConfirmedApplicationDialog({
  target,
  onClose,
}: {
  target: { applicationId: string; campaignTitle: string } | null;
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setReason('');
    setError(null);
    onClose();
  };

  const cancel = () => {
    if (!target) return;
    setError(null);
    startTransition(async () => {
      const result = await cancelConfirmedApplicationAction({
        applicationId: target.applicationId,
        reason,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('참여를 취소했습니다.');
      close();
    });
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>참여를 취소하시겠어요?</DialogTitle>
          <DialogDescription>{target?.campaignTitle}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="cancel-reason">취소 사유 *</Label>
            <Textarea
              id="cancel-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="참여가 어려워진 이유를 알려주세요."
            />
          </div>
          <ul className="text-muted-foreground space-y-1 border-t pt-3 text-sm">
            <li>· 취소 시, 즉시 취소가 확정되며 되돌릴 수 없습니다.</li>
            <li>· 확정 이후의 취소는 다음 캠페인 선정에 불이익이 될 수 있습니다.</li>
            <li>· 같은 캠페인에는 다시 신청할 수 없습니다.</li>
          </ul>
          {error && <p className="text-destructive text-sm">{error}</p>}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={close} disabled={pending}>
            닫기
          </Button>
          <Button variant="destructive" onClick={cancel} disabled={pending || !reason.trim()}>
            {pending ? '취소 중...' : '참여 취소하기'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// 일정일(체험단 이용일 / 기자단 발행 가능일)이 3일 이내로 남은 건. 직접 처리 대신
// 1:1 문의로 넘긴다. 문의 유형과
// 본문은 신청 id만 넘겨 서버가 채운다 — 캠페인명·이용일을 URL에 실으면 접근
// 로그에 개인 일정이 남는다.
export function SelfServiceClosedDialog({
  target,
  onClose,
}: {
  target: SelfServiceClosedTarget | null;
  onClose: () => void;
}) {
  const dateLabel = target?.fields.visitDateShortLabel ?? '이용일';
  // 수정은 신청 하한(오늘 포함 3일 뒤까지 불가)과, 변경·취소는 3일 컷오프와 맞춘다.
  const days = target?.kind === 'edit' ? APPLICATION_LEAD_DAYS - 1 : SELF_SERVICE_CUTOFF_DAYS;
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {target?.kind === 'confirm'
              ? '참여 확정 기한이 지났습니다'
              : `${dateLabel}이 ${days}일 이내로 남았습니다`}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-1 pt-1">
              <p>
                {target?.kind === 'edit'
                  ? '직접 수정이 어렵습니다.'
                  : target?.kind === 'confirm'
                    ? '직접 참여 확정이 어렵습니다.'
                    : '직접 변경/취소가 어렵습니다.'}
              </p>
              <p>고객센터 1:1 문의로 요청해주시면 확인 후 처리 도와드리겠습니다.</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={onClose}>
            닫기
          </Button>
          <Button asChild>
            <Link href={`/support/inquiry?about=${target?.applicationId}&kind=${target?.kind}`}>
              1:1 문의하기
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// 검토 대기 신청 취소 확인. 사유는 받지 않는다(회의 요청) — 정말 취소할 건지만
// 확인한다. 이 단계 취소는 불이익이 없고, 같은 캠페인에 다시 신청할 수 있다.
//
// 단, 날짜가 신청 하한(오늘 + 4일) 안으로 들어온 건은 취소를 막지는 않되 크게
// 경고한다. 임박 건은 [수정]이 1:1 문의로 넘어가서 「취소 후 같은 일정으로 재신청」을
// 시도하는 경우가 생기는데, 재신청 폼도 같은 하한을 걸어 그 일정은 다시 고를 수
// 없다. 모르고 취소한 뒤 복구를 요청하는 문의가 수정 문의보다 처리가 무겁다.
export function CancelPendingApplicationDialog({
  target,
  onClose,
}: {
  target: CancelPendingTarget | null;
  onClose: () => void;
}) {
  const applicationId = target?.applicationId ?? null;
  const imminent = target !== null && !isApplicableDate(target.visitDate);
  const dateLabel = target?.fields.visitDateShortLabel ?? '이용일';
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const cancel = () => {
    if (!applicationId) return;
    setError(null);
    startTransition(async () => {
      const result = await cancelPendingApplicationAction(applicationId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('신청을 취소했습니다.');
      onClose();
    });
  };

  return (
    <Dialog open={applicationId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>신청을 취소하시겠어요?</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-1 pt-1">
              <p>아직 검토 전 단계라 불이익은 없습니다.</p>
              <p>취소한 뒤에도 같은 캠페인에 다시 신청할 수 있습니다.</p>
            </div>
          </DialogDescription>
        </DialogHeader>
        {imminent && (
          <div className="border-destructive/40 bg-destructive/5 text-destructive space-y-1 rounded-md border p-3 text-sm">
            <p className="font-medium">
              현재 {dateLabel}({target.visitDate})로는 다시 신청할 수 없습니다.
            </p>
            <p>
              재신청 시 {earliestApplicableDate()} 이후 날짜만 선택할 수 있습니다.
              <br />
              수정이 필요한 경우 1:1 문의로 요청해주세요.
            </p>
          </div>
        )}
        {error && <p className="text-destructive text-sm">{error}</p>}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={onClose} disabled={pending}>
            닫기
          </Button>
          {imminent && (
            <Button asChild variant="outline">
              <Link href={`/support/inquiry?about=${applicationId}&kind=edit`}>1:1 문의하기</Link>
            </Button>
          )}
          <Button variant="destructive" onClick={cancel} disabled={pending}>
            {pending ? '취소 중...' : '신청 취소하기'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
