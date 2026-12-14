'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { ackSelfCancelRecords } from '@/lib/admin-alerts/cancel-ack';
import { alertConfirmedCancel } from '@/lib/admin-alerts/confirmed-cancel';
import {
  sendCancellationAlimtalk,
  sendScheduleChangedAlimtalk,
  sendScheduleChangeRejectedAlimtalk,
  sendUnavailableNoticeAlimtalk,
} from '@/lib/aligo';
import { notify } from '@/lib/application-notify';
import {
  claimApplicationStatus,
  lockApplication,
  runTransition,
  STALE_APPLICATION_MESSAGE,
  StaleApplicationError,
} from '@/lib/application-transition';
import {
  recordApplicationChange,
  voidPendingScheduleChanges,
  type ApplicationSnapshot,
} from '@/lib/audit/application-change';
import { canManageCampaign, requireAdmin, requireProfile } from '@/lib/auth';
import {
  APPLICATION_LEAD_DAYS,
  applicationFieldConfig,
  campaignPaysFee,
  canAdminAdjustSchedule,
  canAdminManageVisit,
  canEditConfirmationAnswers,
  canRevertTerminalStatus,
  canSelfServiceByDate,
  canTransition,
  countScheduleChangeQuota,
  earliestApplicableDate,
  extraAnswerDrafts,
  isApplicableDate,
  isPaidArticle,
  isValidTimeSlot,
  latestCancelChange,
  mannerScoreDeltaForTransition,
  nextContentDueAt,
  parseExtraApplicationAnswers,
  parseExtraApplicationFields,
  REASON_MAX_LENGTH,
  retainOwnedExtraAnswerFiles,
  revertTargetStatus,
  SCHEDULE_CHANGE_LIMIT,
  SELF_SERVICE_CUTOFF_DAYS,
  selfServiceActions,
  shiftedContentDueAt,
  SPOT_FILLING_STATUSES,
  toExtraApplicationAnswers,
  tooLongMessage,
  validateApplicationHeadcount,
  validateExtraApplicationAnswers,
  validateVisitDateInWindow,
  validateVisitSchedule,
  visitWindowFromColumns,
  type ApplicationStatus,
  type CampaignType,
  type ConfirmationReviewStatus,
} from '@/lib/domain';
import { applyMannerDelta } from '@/lib/manner-score';
import { prisma } from '@/lib/prisma';
import { getFilledSpotCount } from '@/lib/queries/spots';
import {
  notifyReservationChange,
  onReservationCancelled,
  reconcileReservationAfterRestore,
} from '@/lib/reservation-request';

import { revalidateAdminArea } from './revalidate';

export type ApplicationChangeResult = { ok: true } | { ok: false; error: string };

async function revalidateForApplication(applicationId: string): Promise<void> {
  revalidatePath('/me');
  revalidatePath(`/me/applications/${applicationId}`);
  await revalidateAdminArea();
}

// ── 관리자 ──────────────────────────────────────────────────────────────────

// 일정일이 바뀔 때 리턴 마감을 함께 옮기는 update 조각. 리턴 대기가 아닌 단계면
// 마감 자체가 없다(체험 진행 중 건은 리턴 대기로 넘길 때 새 이용일 이후로 잡힌다).
//
//   기자단 — 발행 가능일에서 마감을 다시 계산한다(손으로 옮긴 마감은 유지).
//   체험단 — 마감이 리턴 대기 전환일에서 나와 다시 계산할 수 없으므로 이용일이
//            움직인 일수만큼 지금 마감을 옮긴다(손으로 옮긴 마감도 그 값 기준).
//
// `returnReminderSentAt`도 함께 비운다: 마감이 미래로 밀렸는데 발송 플래그가 남아
// 있으면 임박 알림톡이 **영영 나가지 않는다**(크론이 null인 건만 고른다). 앞당긴
// 경우에도 비우는 것은 「마감일 변경」과 같은 규약이다 — 크론이 "마감 2일 전" 하루만
// 고르므로 이미 그날이 지났으면 다시 나가지 않는다.
function scheduleDueDateUpdate(args: {
  campaignType: CampaignType;
  status: ApplicationStatus;
  previousVisitDate: Date;
  nextVisitDate: Date;
  currentDueAt: Date | null;
}): { contentDueAt: Date; returnReminderSentAt: null } | Record<string, never> {
  if (args.status !== 'awaiting_return') return {};
  const next = isPaidArticle(args.campaignType)
    ? nextContentDueAt(args)
    : shiftedContentDueAt(args);
  return next ? { contentDueAt: next, returnReminderSentAt: null } : {};
}

// 검토 대상 요청을 읽고 권한을 확인한다. Prisma는 RLS를 우회하므로 여기서
// 캠페인 소유(canManageCampaign)까지 봐야 브랜드 계정이 남의 건을 못 만진다.
async function loadPendingChangeForAdmin(changeId: string) {
  const profile = await requireAdmin();
  const change = await prisma.applicationChange.findUnique({
    where: { id: changeId },
    select: {
      id: true,
      type: true,
      status: true,
      after: true,
      reviewedAt: true,
      application: {
        select: {
          id: true,
          status: true,
          visitDate: true,
          applicantTime: true,
          // 발행 가능일이 바뀌면 리턴 마감도 따라 옮긴다(scheduleDueDateUpdate).
          contentDueAt: true,
          campaign: {
            select: {
              id: true,
              brandId: true,
              deletedAt: true,
              campaignType: true,
              collectsApplicantTime: true,
              // 협의된 날짜도 이용 가능 기간 밖으로는 확정하지 않는다.
              visitPeriodStartAt: true,
              visitPeriodEndAt: true,
              visitBlockedDates: true,
            },
          },
        },
      },
    },
  });
  if (!change || change.type !== 'schedule_change_request') {
    return { ok: false as const, error: '일정 변경 요청을 찾을 수 없습니다.' };
  }
  if (!canManageCampaign(profile, { brandId: change.application.campaign.brandId })) {
    return { ok: false as const, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  return { ok: true as const, profile, change };
}

// 검토 창을 열었다는 표시. 헤더 알림 뱃지의 "확인 안 한 요청"에서 빠진다.
// 운영자별로 세지 않기로 해서(누구든 한 번 열면 확인) 이미 찍혀 있으면 둔다.
export async function markChangeRequestReviewedAction(
  changeId: string,
): Promise<ApplicationChangeResult> {
  const loaded = await loadPendingChangeForAdmin(changeId);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  if (loaded.change.reviewedAt) return { ok: true };

  await prisma.applicationChange.update({
    where: { id: changeId },
    data: { reviewedAt: new Date() },
  });
  await revalidateAdminArea();
  return { ok: true };
}

export interface ApproveScheduleChangeInput {
  changeId: string;
  // 실제로 확정할 이용일. 업체 사정으로 협의한 날짜가 요청과 다를 수 있어
  // 관리자가 고칠 수 있다(기본값은 요청 날짜).
  visitDate: string;
  applicantTime?: string;
}

// 일정 변경 요청 승인. 지원의 진행 상태(선정됨/참여 확정)는 건드리지 않고
// 이용일만 바꾼다 — 상태를 옮기면 승인 후 원래 상태를 따로 기억해야 한다.
export async function approveScheduleChangeAction(
  input: ApproveScheduleChangeInput,
): Promise<ApplicationChangeResult> {
  const loaded = await loadPendingChangeForAdmin(input.changeId);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const { profile, change } = loaded;
  if (change.status !== 'pending') return { ok: false, error: '이미 처리된 요청입니다.' };
  if (!input.visitDate) return { ok: false, error: '확정할 이용일을 선택해주세요.' };
  // 요청 뒤에 일정을 더는 손댈 수 없는 단계로 넘어간 건(검수 중·종료 등)은 승인하지 않는다.
  // 그런 전이는 대기 요청을 무효로 닫지만, 이 규칙이 생기기 전에 남은 요청도 있을 수 있다.
  if (
    !canAdminAdjustSchedule(change.application.status, change.application.campaign.campaignType)
  ) {
    return { ok: false, error: '지금 상태에서는 일정을 변경할 수 없습니다.' };
  }

  // 관리자 경로는 **기간만 하드, 불가일은 통과**시킨다(enforceBlocked: false).
  // 「변경 승인」은 업체와 협의가 끝난 결과를 반영하는 자리라, 업체가 예외적으로
  // 휴무일에 받아주기로 한 건을 입력할 수 없으면 그 상황을 처리할 경로가 사라진다
  // (일정 변경 1회 제한을 관리자에게 「막지 않고 경고만」으로 둔 것과 같은 판단).
  // 기간 밖은 협의 대상이 아니라 캠페인이 끝난 구간이므로 관리자에게도 막는다.
  const windowError = validateVisitDateInWindow(
    input.visitDate,
    visitWindowFromColumns(change.application.campaign),
    applicationFieldConfig(change.application.campaign.campaignType).visitDateShortLabel,
    { enforceBlocked: false },
  );
  if (windowError) return { ok: false, error: windowError };

  const requested = change.after as { applicantTime?: string | null } | null;
  // 시간은 요청값을 기본으로 두되, 관리자가 넘긴 값이 있으면 그것을 쓴다.
  const applicantTime = input.applicantTime ?? requested?.applicantTime ?? null;
  if (applicantTime !== null && !isValidTimeSlot(applicantTime)) {
    return { ok: false, error: '이용 시간은 30분 단위로 선택해주세요.' };
  }

  const dueAt = scheduleDueDateUpdate({
    campaignType: change.application.campaign.campaignType,
    status: change.application.status,
    previousVisitDate: change.application.visitDate,
    nextVisitDate: new Date(input.visitDate),
    currentDueAt: change.application.contentDueAt,
  });

  // 지원건 → 요청 순서로 조건부로 쓴다(lib/application-transition.ts). 취소가 지원건을
  // 먼저 잠그고 요청을 무효로 닫는 것과 같은 순서라 서로 기다리다 교착되지 않는다.
  // 그 사이 취소·무효·다른 승인/거절이 먼저 끝났으면 둘 중 하나가 0건이 되어 전부 되돌린다
  // — 예전에는 무효로 닫힌 요청을 승인으로 덮어쓰고 취소된 건에 「일정 변경 완료」를 보냈다.
  const committed = await runTransition(async (tx) => {
    await claimApplicationStatus(tx, change.application.id, change.application.status, {
      visitDate: new Date(input.visitDate),
      applicantTime,
      ...dueAt,
    });
    const claimed = await tx.applicationChange.updateMany({
      where: { id: change.id, status: 'pending' },
      data: {
        status: 'approved',
        confirmedVisitDate: new Date(input.visitDate),
        confirmedApplicantTime: applicantTime,
        actorId: profile.id,
        actorName: profile.name,
        actedAt: new Date(),
        // 승인 처리 자체가 확인이므로 열어본 적 없이 승인해도 뱃지에서 빠진다.
        reviewedAt: change.reviewedAt ?? new Date(),
      },
    });
    if (claimed.count !== 1) throw new StaleApplicationError();
  });
  if (!committed.ok) {
    await revalidateForApplication(change.application.id);
    return { ok: false, error: '이미 처리되었거나 지금은 승인할 수 없는 요청입니다.' };
  }

  await notify(change.application.id, 'schedule-changed', (t) =>
    sendScheduleChangedAlimtalk({ ...t, confirmedDateTime: t.visitDateTime }),
  );
  // 예약 요청이 이미 나간 건이면 담당자에게 「예약 변경」을 보낸다(아니면 조용히 넘어간다).
  await notifyReservationChange(change.application.id, {
    visitDate: change.application.visitDate.toISOString().slice(0, 10),
    applicantTime: change.application.applicantTime,
  });
  await revalidateForApplication(change.application.id);
  return { ok: true };
}

export interface RejectScheduleChangeInput {
  changeId: string;
  rejectReason: string;
}

// 일정 변경 요청 거절. 기존 이용일은 그대로 두고, 사유는 인플루언서에게 그대로
// 노출된다. 거절된 요청은 1회 제한을 소진하지 않아 다시 신청할 수 있다.
export async function rejectScheduleChangeAction(
  input: RejectScheduleChangeInput,
): Promise<ApplicationChangeResult> {
  const loaded = await loadPendingChangeForAdmin(input.changeId);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const { profile, change } = loaded;
  if (change.status !== 'pending') return { ok: false, error: '이미 처리된 요청입니다.' };

  const rejectReason = input.rejectReason.trim();
  if (!rejectReason) return { ok: false, error: '거절 사유를 입력해주세요.' };
  if (rejectReason.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('거절 사유', REASON_MAX_LENGTH) };
  }

  // 아직 대기 중일 때만 거절한다. 그 사이 승인·무효(취소·검수 진입)로 닫힌 요청에
  // 거절 알림톡이 나가면 안 된다 — 예전에는 승인과 겹치면 두 알림톡이 모두 나갔다.
  const claimed = await prisma.applicationChange.updateMany({
    where: { id: change.id, status: 'pending' },
    data: {
      status: 'rejected',
      rejectReason,
      actorId: profile.id,
      actorName: profile.name,
      actedAt: new Date(),
      reviewedAt: change.reviewedAt ?? new Date(),
    },
  });
  if (claimed.count !== 1) {
    await revalidateForApplication(change.application.id);
    return { ok: false, error: '이미 처리된 요청입니다.' };
  }

  const requested = change.after as { visitDate?: string; applicantTime?: string | null } | null;
  const requestedDateTime = requested?.visitDate
    ? `${requested.visitDate}${requested.applicantTime ? ` ${requested.applicantTime}` : ''}`
    : '-';
  await notify(change.application.id, 'schedule-rejected', (t) =>
    sendScheduleChangeRejectedAlimtalk({ ...t, requestedDateTime, reason: rejectReason }),
  );
  await revalidateForApplication(change.application.id);
  return { ok: true };
}

// 업체 사정 처리(조정·안내·취소)가 공유하는 로드 + 권한 확인.
async function loadApplicationForAdmin(applicationId: string) {
  const profile = await requireAdmin();
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      id: true,
      status: true,
      visitDate: true,
      applicantTime: true,
      contentDueAt: true,
      influencerId: true,
      // campaignType: 처리 가능 구간·라벨·알림톡 템플릿이 전부 여기서 갈린다.
      campaign: {
        select: {
          brandId: true,
          collectsApplicantTime: true,
          campaignType: true,
          paidArticleFee: true,
          visitPeriodStartAt: true,
          visitPeriodEndAt: true,
          visitBlockedDates: true,
        },
      },
      // 승인 대기 중인 요청이 있으면 이용일 조정을 막는다(아래 참고).
      changes: {
        where: { type: 'schedule_change_request', status: 'pending' },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!application) return { ok: false as const, error: '신청 내역을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, { brandId: application.campaign.brandId })) {
    return { ok: false as const, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  // 체험단은 체험 진행 중 · 리턴 대기까지 열린다(canAdminManageVisit). 두 흐름 모두
  // 콘텐츠를 제출한 뒤(리턴 확인 중 이후)와 종료 상태에서는 닫힌다. 문구를 상태별로
  // 가르지 않는 이유: 이제 닫히는 자리가 흐름마다 둘 이상이라 한 문장으로 맞출 수 없다.
  if (!canAdminManageVisit(application.status, application.campaign.campaignType)) {
    return { ok: false as const, error: '지금 상태에서는 이 처리를 할 수 없습니다.' };
  }
  return { ok: true as const, profile, application };
}

export interface AdjustVisitScheduleInput {
  applicationId: string;
  visitDate: string;
  applicantTime?: string;
  // 이 조정이 인플루언서 요청(이용일 임박으로 1:1 문의를 통해 들어온 건)에서
  // 나온 것인지. true면 일정 변경 1회를 소진한다.
  requestedByInfluencer: boolean;
  // 이력에만 남고 인플루언서에게는 보이지 않는다.
  adminNote?: string;
}

// 협의를 마친 이용일을 반영한다. 1회 제한 소진 여부는 **누가 요청했는지**로
// 갈린다 — 업체 사정 조정은 인플루언서 귀책이 아니라 세지 않고, 임박해서 직접
// 처리하지 못한 건을 대신 반영한 경우는 본인이 쓴 1회로 센다. 대행 건을 세지
// 않으면 임박 → 문의 → 조정을 반복해 제한을 무한히 우회할 수 있다.
export async function adjustVisitScheduleAction(
  input: AdjustVisitScheduleInput,
): Promise<ApplicationChangeResult> {
  const loaded = await loadApplicationForAdmin(input.applicationId);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const { profile, application } = loaded;
  if ((input.adminNote?.trim().length ?? 0) > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('관리자 메모', REASON_MAX_LENGTH) };
  }

  // 대기 중인 요청을 두고 여기서 날짜를 바꾸면 요청은 계속 대기로 남고(알림·필터에
  // 그대로 노출) 인플루언서 화면은 "확인 후 안내드립니다"에 머문 채 이용일만 바뀐다.
  // 협의한 날짜로 확정하는 일은 요청 검토 > 변경 승인이 이미 하므로 그쪽으로 보낸다.
  if (application.changes.length > 0) {
    return {
      ok: false,
      error: '승인 대기 중인 일정 변경 요청이 있습니다. [요청 검토]에서 승인 또는 거절해 주세요.',
    };
  }

  // 일정 변경을 아예 받지 않는 타입이면 관리자도 날짜를 바꾸지 않는다 —
  // 인플루언서 쪽(requestScheduleChangeAction)과 같은 규약.
  if (!applicationFieldConfig(application.campaign.campaignType).allowsScheduleChange) {
    return {
      ok: false,
      error: '이 캠페인 유형은 일정 변경을 지원하지 않습니다.',
    };
  }

  const visitLabel = applicationFieldConfig(application.campaign.campaignType).visitDateShortLabel;
  if (!input.visitDate) return { ok: false, error: `조정할 ${visitLabel}을 선택해주세요.` };
  // 「이용일 변경」도 협의 결과를 반영하는 자리다 — 변경 승인과 같은 규약으로
  // 기간만 하드로 막고 불가일은 통과시킨다(어드민 달력이 회색으로 경고한다).
  const windowError = validateVisitDateInWindow(
    input.visitDate,
    visitWindowFromColumns(application.campaign),
    visitLabel,
    { enforceBlocked: false },
  );
  if (windowError) return { ok: false, error: windowError };

  const collectsApplicantTime = application.campaign.collectsApplicantTime;
  const applicantTime = collectsApplicantTime
    ? (input.applicantTime ?? application.applicantTime)
    : null;
  if (applicantTime !== null && !isValidTimeSlot(applicantTime)) {
    return { ok: false, error: '이용 시간은 30분 단위로 선택해주세요.' };
  }

  const before = {
    visitDate: application.visitDate.toISOString().slice(0, 10),
    applicantTime: application.applicantTime,
  };
  if (before.visitDate === input.visitDate && before.applicantTime === applicantTime) {
    return { ok: false, error: '현재 일정과 같습니다.' };
  }

  const dueAt = scheduleDueDateUpdate({
    campaignType: application.campaign.campaignType,
    status: application.status,
    previousVisitDate: application.visitDate,
    nextVisitDate: new Date(input.visitDate),
    currentDueAt: application.contentDueAt,
  });

  await prisma.$transaction(async (tx) => {
    await tx.application.update({
      where: { id: application.id },
      data: { visitDate: new Date(input.visitDate), applicantTime, ...dueAt },
    });
    await recordApplicationChange(
      {
        applicationId: application.id,
        type: 'schedule_adjust',
        status: 'approved',
        before,
        after: { visitDate: input.visitDate, applicantTime },
        confirmedVisitDate: input.visitDate,
        confirmedApplicantTime: applicantTime,
        requestedByInfluencer: input.requestedByInfluencer,
        adminNote: input.adminNote?.trim() || undefined,
        actor: { id: profile.id, name: profile.name },
      },
      tx,
    );
  });

  await notify(application.id, 'schedule-adjusted', (t) =>
    sendScheduleChangedAlimtalk({ ...t, confirmedDateTime: t.visitDateTime }),
  );
  // 예약 요청이 이미 나간 건이면 담당자에게 「예약 변경」을 보낸다.
  await notifyReservationChange(application.id, before);
  await revalidateForApplication(application.id);
  return { ok: true };
}

export interface SendUnavailableNoticeInput {
  applicationId: string;
  reason: string;
}

// 업체 사정으로 해당 일자 진행이 불가함을 알린다. 상태·이용일은 건드리지 않고
// 이력만 남긴다 — 재조율은 1:1 문의로 이어지고, 협의가 끝나면 이용일 조정이나
// 불이익 없는 취소로 마무리된다.
export async function sendUnavailableNoticeAction(
  input: SendUnavailableNoticeInput,
): Promise<ApplicationChangeResult> {
  const loaded = await loadApplicationForAdmin(input.applicationId);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const { profile, application } = loaded;

  // 이용할 업장도 이용일도 없는 타입(기자단)에는 보낼 상황 자체가 없다. 화면도 버튼을
  // 감추지만 서버가 1차 방어선이다 — 통과시키면 "이용 예정 일시"가 박힌 등록본이
  // 발행 가능일 값과 함께 나간다.
  if (!applicationFieldConfig(application.campaign.campaignType).showsUnavailableNotice) {
    return { ok: false, error: '이 캠페인 유형에는 이용 불가 안내를 보낼 수 없습니다.' };
  }

  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: '이용 불가 사유를 입력해주세요.' };
  if (reason.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('이용 불가 사유', REASON_MAX_LENGTH) };
  }

  await recordApplicationChange({
    applicationId: application.id,
    type: 'unavailable_notice',
    status: 'approved',
    before: {
      visitDate: application.visitDate.toISOString().slice(0, 10),
      applicantTime: application.applicantTime,
    },
    reason,
    actor: { id: profile.id, name: profile.name },
  });

  await notify(application.id, 'unavailable-notice', (t) =>
    sendUnavailableNoticeAlimtalk({ ...t, reason }),
  );
  await revalidateForApplication(application.id);
  return { ok: true };
}

export interface CancelWithoutPenaltyInput {
  applicationId: string;
  reason: string;
}

// 업체 사정으로 진행이 불가해 취소한다. 본인 사정이 아니므로 매너 온도를
// 건드리지 않는다 — 같은 participation_cancel이라도 penaltyWaived로 구분되고,
// 마이페이지에도 "업체 사정으로 취소"로 표시된다.
export async function cancelWithoutPenaltyAction(
  input: CancelWithoutPenaltyInput,
): Promise<ApplicationChangeResult> {
  const loaded = await loadApplicationForAdmin(input.applicationId);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const { profile, application } = loaded;

  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: '취소 사유를 입력해주세요.' };
  if (reason.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('취소 사유', REASON_MAX_LENGTH) };
  }
  if (
    !canTransition(
      application.status,
      'cancelled',
      application.campaign.campaignType,
      campaignPaysFee(application.campaign),
    )
  ) {
    return { ok: false, error: '취소할 수 없는 상태입니다.' };
  }

  const committed = await runTransition(async (tx) => {
    await claimApplicationStatus(tx, application.id, application.status, { status: 'cancelled' });
    await recordApplicationChange(
      {
        applicationId: application.id,
        type: 'participation_cancel',
        status: 'approved',
        before: {
          // 취소 철회가 되돌릴 상태.
          status: application.status,
          visitDate: application.visitDate.toISOString().slice(0, 10),
          applicantTime: application.applicantTime,
        },
        reason,
        penaltyWaived: true,
        actor: { id: profile.id, name: profile.name },
      },
      tx,
    );
    await voidPendingScheduleChanges(application.id, tx);
  });
  if (!committed.ok) {
    await revalidateForApplication(application.id);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  // 통보 없이 취소되면 참여가 확정된 줄 알고 현지에 갈 수 있다(2026-08-06 회의).
  // 발송은 트랜잭션 밖 — 실패해도 취소 자체는 유효하고 로그만 남는다(notify).
  await notify(application.id, 'cancellation', (t) => sendCancellationAlimtalk({ ...t, reason }));
  // 예약 현황 시트의 줄을 지우고, 예약 요청이 이미 나간 건이면 담당자에게 「예약 취소」를
  // 보낸다. 사유는 싣지 않는다.
  await onReservationCancelled(application.id, 'admin');

  await revalidateForApplication(application.id);
  return { ok: true };
}

export interface RevertTerminalStatusInput {
  applicationId: string;
  // 정원이 이미 찬 캠페인인데도 복구할지. 확인 창에서 경고를 본 뒤에만 true로 온다
  // (아래 overCapacity 참고).
  force?: boolean;
  // 이력에만 남고 인플루언서에게는 보이지 않는다 — 이용일 조정과 같은 규약.
  adminNote?: string;
}

// 정원 초과는 막지 않고 알린다 — 예외를 만들 수 있는 사람이 관리자다(이용일 조정의
// 1회 초과 경고와 같은 판단). 대신 **모르고 넘어가는 것**은 막아야 하므로, 화면이
// 가진 적 없는 숫자(현재 점유·모집 인원)를 돌려주고 다시 부르게 한다.
export type RevertTerminalStatusResult =
  | { ok: true; restoredStatus: ApplicationStatus }
  | { ok: false; error: string; overCapacity?: { filled: number; totalSpots: number } };

// 종료 상태 철회 — **취소**되거나 **거절**된 지원건을 직전 상태로 되돌린다. 담당자
// 착오를 바로잡는 자리만이 아니다 — 1:1 문의로 정보를 보완했거나 개별 상담을 거쳐
// 진행하기로 정한 건을 되살리는 쪽이 오히려 흔하다(이용일 조정·불이익 없이 취소와
// 같은 성격: 협의를 마친 결과를 반영한다).
//
// 두 처리를 한 액션에 두는 이유: 가드·원장·재검증이 같고, 다른 점은 복구 대상을 어디서
// 얻는지 하나뿐이다(revertTargetStatus가 그 차이를 흡수한다). 갈라 두면 한쪽만 고치는
// 드리프트가 생긴다.
//
//   취소 — 원장 취소 기록의 before.status만이 근거다. 지원건에는 `cancelled` 하나만
//          남고 participation_cancel은 selected·confirmation_review·confirmed·
//          in_progress·awaiting_return 어디서든 오므로 역추정할 수 없다. 스냅샷이
//          없는 옛 건은 철회 대상이 아니다(백필로 채운다).
//   거절 — `rejected`로 들어오는 전이가 pending 하나뿐이라 전이표가 답을 준다.
//          스냅샷도 백필도 필요 없고, 매너 온도 감점도 정원 점유도 없다.
//
// **관리자 전용이다** (requireAdmin). 인플루언서 셀프 철회를 열지 않는 이유는
// 정원 초과·마감 경과 같은 부작용을 사람이 판단해야 하고, 본인 실수 건은 1:1 문의로
// 들어와 운영팀이 처리하는 기존 동선이 이미 있기 때문이다. 입점사도 제외한다 —
// 되돌리기는 취소·거절보다 파급이 크다.
//
// 정식 상태 머신을 타지 않는다: 두 상태 모두 종료 상태라 전이표에 나가는 길이 없고,
// 길을 내면 어드민 목록이 끝난 건에 「선정」 같은 다음 단계 버튼을 그리게 된다.
// 대신 **복구 대상을 값 하나로 못박아** 임의 상태로 되살아나는 것을 막는다.
export async function revertTerminalStatusAction(
  input: RevertTerminalStatusInput,
): Promise<RevertTerminalStatusResult> {
  const profile = await requireAdmin();
  if ((input.adminNote?.trim().length ?? 0) > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('관리자 메모', REASON_MAX_LENGTH) };
  }

  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: {
      id: true,
      status: true,
      influencerId: true,
      campaignId: true,
      campaign: { select: { brandId: true, campaignType: true, totalSpots: true } },
      // 최신순 — revertTargetStatus가 첫 취소 기록을 집는다. 건당 몇 줄 수준이라
      // 전부 읽어도 부담이 없다(어드민 상세가 이미 같은 방식으로 읽는다).
      changes: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, type: true, before: true, mannerDelta: true },
      },
    },
  });
  if (!application) return { ok: false, error: '신청 내역을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, { brandId: application.campaign.brandId })) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  if (!canRevertTerminalStatus(application.status)) {
    return { ok: false, error: '취소 또는 미선정된 지원건만 철회할 수 있습니다.' };
  }

  const changes = application.changes.map((c) => ({
    ...c,
    before: (c.before as ApplicationSnapshot | null) ?? undefined,
  }));
  const restoredStatus = revertTargetStatus({
    status: application.status,
    campaignType: application.campaign.campaignType,
    entriesNewestFirst: changes,
  });
  if (!restoredStatus) {
    return {
      ok: false,
      error:
        '취소 직전 상태가 기록되지 않은 건이라 철회할 수 없습니다. 지원 상태를 직접 옮겨 주세요.',
    };
  }
  // 되돌릴 감점은 취소 기록에만 있다 — 거절은 애초에 감점이 없어 null이 된다.
  const cancelChange = latestCancelChange(changes);

  // 취소로 풀린 자리를 다시 차지한다. 그 사이 다른 지원자를 선정했다면 정원을
  // 넘기게 되므로 숫자를 보여주고 한 번 더 확인받는다. 모집현황 게이지가 실시간
  // 산출이라(getFilledSpotCounts) 초과분은 조용히 넘치지 않고 그대로 드러난다.
  //
  // 미선정 철회는 여기 걸리지 않는다 — 복구 대상이 검토 대기라 정원을 차지하지 않고,
  // `rejected` 역시 차지하지 않았다(자리를 되찾는 것이 아니다).
  if (SPOT_FILLING_STATUSES.includes(restoredStatus) && !input.force) {
    const filled = await getFilledSpotCount(application.campaignId);
    if (filled >= application.campaign.totalSpots) {
      return {
        ok: false,
        error: '정원이 이미 찬 캠페인입니다.',
        overCapacity: { filled, totalSpots: application.campaign.totalSpots },
      };
    }
  }

  const committed = await runTransition(async (tx) => {
    // 상태만 되돌린다. 취소·거절이 건드리지 않은 값(confirmedAt·확정 정보·
    // contentDueAt)은 그대로 남아 있어 함께 복구할 것이 없다 — 리턴 마감이
    // 이미 지난 건은 관리자가 「마감일 변경」으로 조정한다. 읽은 종료 상태 그대로일
    // 때만 쓴다 — 철회를 두 번 누르면 감점 복구가 두 번 들어가던 자리다.
    await claimApplicationStatus(tx, application.id, application.status, {
      status: restoredStatus,
    });
    // 취소 때 **실제로 적용된** 감점만 되돌린다. 종류에서 -5를 재계산하면 clamp에
    // 걸려 깎였던 건(온도 3에서 -5 → 0, 실제 -3)에 없던 점수를 만들어 준다.
    // 거절에는 감점이 없어 0이 넘어가고 applyMannerDelta가 즉시 빠져나온다.
    const applied = await applyMannerDelta(
      tx,
      application.influencerId,
      -(cancelChange?.mannerDelta ?? 0),
    );
    await recordApplicationChange(
      {
        applicationId: application.id,
        type: application.status === 'cancelled' ? 'cancel_revert' : 'reject_revert',
        status: 'approved',
        before: { status: application.status },
        after: { status: restoredStatus },
        adminNote: input.adminNote?.trim() || undefined,
        mannerDelta: applied !== 0 ? applied : undefined,
        actor: { id: profile.id, name: profile.name },
      },
      tx,
    );
    // 되살린 건이 「확정 이후 취소」 알림에 남아 있으면 처리를 마친 일이 다시
    // 일감으로 보인다. 상태가 cancelled를 떠나 조건에서 이미 빠지지만, 그것만으로는
    // 부족하다 — 철회 뒤 관리자가 다시 취소로 옮기면 옛 본인 취소 기록이 미확인인
    // 채 되살아나 **관리자가 한 취소가 「본인 취소」로 뜬다.**
    await ackSelfCancelRecords(application.id, profile.id, tx);
  });
  if (!committed.ok) {
    await revalidateForApplication(application.id);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  // 알림톡은 나가지 않는다 — 철회용 등록본이 없고, 신규 템플릿은 사전 심사 통과분만
  // 쓸 수 있다. 인플루언서에게 알려야 하면 「특이사항 안내」로 보낸다(그쪽은 심사를
  // 통과한 통합 템플릿을 쓴다). 확인 창이 그 사실을 알린다.
  //
  // 미선정은 애초에 안내 알림톡이 없어(발송 지점에 「미선정 안내」가 없다) 철회도
  // 통보할 것이 없다 — 인플루언서 화면의 상태만 조용히 검토 대기로 돌아간다.
  //
  // 무효로 닫힌 일정 변경 요청(voidPendingScheduleChanges)도 되살리지 않는다:
  // 되살리면 이미 지난 날짜를 가리키는 요청이 어드민 알림에 다시 뜬다. 복구된
  // 단계에서는 본인이 다시 요청할 수 있고, 무효 건은 1회 제한을 소진하지 않는다.
  //
  // 예약 취소 카드가 아직 나가지 않았다면 담당자는 취소를 모른다 — 그 카드를 무효로 하고
  // 지우려던 예약 현황 시트 줄을 되살린다. 이미 나갔으면 운영자가 [검수 완료]로 다시 맡긴다.
  if (application.status === 'cancelled') {
    await reconcileReservationAfterRestore(application.id);
  }
  await revalidateForApplication(application.id);
  return { ok: true, restoredStatus };
}

// ── 인플루언서 ──────────────────────────────────────────────────────────────

export interface UpdatePendingApplicationInput {
  // 캠페인이 정의한 추가 질문의 답변. 클라이언트 목록을 그대로 믿지 않고 캠페인 정의를
  // 기준으로 재검증·재조립한다(신청 액션과 같은 규약).
  extraAnswers?: unknown;
  applicationId: string;
  visitDate: string;
  // 캠페인이 이용 시간을 받는 경우에만 전달된다.
  applicantTime?: string;
  numAdults: number;
  numChildren: number;
}

// 검토 대기 단계의 신청 내용 수정. 아직 심사 전이라 자유롭게 고칠 수 있고
// 불이익도 없다. 소셜 채널·동의 항목은 건드리지 않는다 — 채널은 심사 근거라
// 신청 당시 상태를 보존하고, 동의는 이미 받았기 때문이다(기획서 5장).
export async function updatePendingApplicationAction(
  input: UpdatePendingApplicationInput,
): Promise<ApplicationChangeResult> {
  const profile = await requireProfile();

  if (!input.visitDate) return { ok: false, error: '필수 정보가 누락되었습니다.' };

  // 소유권 확인은 조회 조건으로 건다 — 남의 신청 id를 넣어도 찾지 못한다.
  const application = await prisma.application.findFirst({
    where: { id: input.applicationId, influencerId: profile.id },
    select: {
      id: true,
      status: true,
      visitDate: true,
      applicantTime: true,
      numAdults: true,
      numChildren: true,
      extraAnswers: true,
      campaign: {
        select: {
          collectsApplicantTime: true,
          campaignType: true,
          // 인원 상한 — 신청 폼과 같은 함수로 재검증한다.
          baseHeadcount: true,
          extraApplicationFields: true,
          visitPeriodStartAt: true,
          visitPeriodEndAt: true,
          visitBlockedDates: true,
        },
      },
    },
  });
  if (!application) return { ok: false, error: '신청 내역을 찾을 수 없습니다.' };
  if (application.status !== 'pending') {
    return { ok: false, error: '검토 대기 상태에서만 수정할 수 있습니다.' };
  }
  // 저장된 날짜가 하한(오늘 + 4일) 안으로 들어온 건은 어떤 항목이든 직접 고칠 수
  // 없다. 버튼이 안내 창으로 돌리지만 창을 열어둔 채 자정이 지날 수 있어 여기서 본다.
  if (!isApplicableDate(application.visitDate.toISOString().slice(0, 10))) {
    const { visitDateShortLabel } = applicationFieldConfig(application.campaign.campaignType);
    return {
      ok: false,
      error: `${visitDateShortLabel}이 ${APPLICATION_LEAD_DAYS - 1}일 이내로 남아 직접 수정할 수 없습니다. 1:1 문의로 알려주세요.`,
    };
  }

  // 인원 규칙은 캠페인 타입이 정한다 — applyToCampaignAction과 같은 판정이어야
  // 한다. 여기서 갈리면 신청은 됐는데 수정이 거절되는 사고가 난다.
  const { visitDateLabel } = applicationFieldConfig(application.campaign.campaignType);
  // priorTotal은 **DB에 저장돼 있던 값**으로 센다(클라이언트가 보낸 값이 아니다).
  // 관리자가 기준인원을 나중에 줄였으면 그 건의 상한은 저장값이다 — 줄이는 건 되고
  // 늘리는 건 막힌다. 날짜만 고치러 들어온 사람이 인원 때문에 막히지 않게 하려는 것.
  const headcountError = validateApplicationHeadcount(application.campaign, input, {
    priorTotal: application.numAdults + application.numChildren,
  });
  if (headcountError) return { ok: false, error: headcountError };

  const collectsApplicantTime = application.campaign.collectsApplicantTime;
  // 본인이 고치는 자리라 신청 폼과 같은 규칙 — 이용 불가 날짜도 하드로 막는다.
  const scheduleError = validateVisitSchedule({
    visitDate: input.visitDate,
    applicantTime: input.applicantTime,
    collectsApplicantTime,
    window: visitWindowFromColumns(application.campaign),
    visitDateLabel,
  });
  if (scheduleError) return { ok: false, error: scheduleError };

  // 추가 질문 답변 — 신청 액션과 같은 규약으로 **클라이언트 목록을 믿지 않는다**.
  // 정의를 기준으로 초안으로 되돌린 뒤 같은 검증을 돌리고 저장 형태도 서버가 만든다.
  const extraFields = parseExtraApplicationFields(application.campaign.extraApplicationFields);
  const extraDrafts = extraAnswerDrafts(
    extraFields,
    // 소유자 폴더 밖의 첨부 경로는 버린다 — 남기면 열리지도 않는 파일 이름만 저장돼
    // 검수자를 오해시킨다. 경로 규칙이 `{ownerProfileId}/…`라 접두사로 가른다.
    retainOwnedExtraAnswerFiles(parseExtraApplicationAnswers(input.extraAnswers), profile.id),
  );
  const answerError = validateExtraApplicationAnswers(extraFields, extraDrafts, (f) => f.label.ko);
  if (answerError) return { ok: false, error: answerError };
  const nextAnswers = toExtraApplicationAnswers(extraFields, extraDrafts);
  const priorAnswers = parseExtraApplicationAnswers(application.extraAnswers);

  // 연락처는 프로필 값이 정본이고 신청 수정으로는 바뀌지 않는다 — before/after가 같다.
  // 번호 등록·변경은 휴대폰 인증을 거치는 「내 정보」에서만(PHONE_REQUIRED_TO_APPLY_MESSAGE).
  const contactPhone = profile.phone;
  const before: ApplicationSnapshot = {
    visitDate: application.visitDate.toISOString().slice(0, 10),
    applicantTime: application.applicantTime,
    numAdults: application.numAdults,
    numChildren: application.numChildren,
    phone: profile.phone,
    extraAnswers: priorAnswers,
  };
  const after: ApplicationSnapshot = {
    visitDate: input.visitDate,
    applicantTime: collectsApplicantTime ? (input.applicantTime ?? null) : null,
    numAdults: input.numAdults,
    numChildren: input.numChildren,
    phone: contactPhone,
    extraAnswers: nextAnswers,
  };

  const committed = await runTransition(async (tx) => {
    // 첫 문장 — 아직 검토 대기일 때만 고친다. 관리자 선정과 겹치면 선정된 건의 날짜가
    // 선정 알림톡이 안내한 날과 달라진다(lib/application-transition.ts).
    await claimApplicationStatus(tx, application.id, application.status, {
      visitDate: new Date(input.visitDate),
      applicantTime: after.applicantTime,
      numAdults: input.numAdults,
      numChildren: input.numChildren,
      extraAnswers: nextAnswers as unknown as Prisma.InputJsonValue,
    });
    await recordApplicationChange(
      {
        applicationId: application.id,
        type: 'application_edit',
        status: 'approved',
        before,
        after,
      },
      tx,
    );
  });
  if (!committed.ok) {
    await revalidateForApplication(application.id);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  await revalidateForApplication(application.id);
  return { ok: true };
}

export interface RequestScheduleChangeInput {
  applicationId: string;
  visitDate: string;
  applicantTime?: string;
  reason: string;
}

// 선정 이후의 일정 변경 요청. 업체 확인이 필요하므로 즉시 반영하지 않고 원장에
// `대기`로 남긴다 — 진행 상태(선정됨/참여 확정)는 그대로 둔다. 상태를 바꾸면
// 승인·거절 후 원래 상태를 따로 기억해야 하고, 모집 정원 집계도 흔들린다.
export async function requestScheduleChangeAction(
  input: RequestScheduleChangeInput,
): Promise<ApplicationChangeResult> {
  const profile = await requireProfile();

  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: '변경 사유를 입력해주세요.' };
  if (reason.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('변경 사유', REASON_MAX_LENGTH) };
  }

  const application = await prisma.application.findFirst({
    where: { id: input.applicationId, influencerId: profile.id },
    select: {
      id: true,
      status: true,
      visitDate: true,
      applicantTime: true,
      campaign: {
        select: {
          collectsApplicantTime: true,
          campaignType: true,
          paidArticleFee: true,
          visitPeriodStartAt: true,
          visitPeriodEndAt: true,
          visitBlockedDates: true,
        },
      },
      // 1회 제한 판정에 조정(대행) 건까지 필요하므로 종류로 좁히지 않는다 —
      // 소진 여부는 consumesScheduleChangeQuota 한 곳에서만 정한다.
      changes: { select: { type: true, status: true, requestedByInfluencer: true } },
    },
  });
  if (!application) return { ok: false, error: '신청 내역을 찾을 수 없습니다.' };
  if (
    !selfServiceActions(application.status, application.campaign.campaignType).includes(
      'schedule_change',
    )
  ) {
    return { ok: false, error: '지금은 일정을 변경할 수 없는 상태입니다.' };
  }
  // 일정 변경을 받지 않는 타입(기자단). 폼이 버튼을 감추지만 서버가 1차 방어선이다 —
  // 통과시키면 이용일 문구의 알림톡이 발행일 변경 건에 발송된다.
  if (!applicationFieldConfig(application.campaign.campaignType).allowsScheduleChange) {
    return {
      ok: false,
      error: '이 캠페인은 일정 변경 요청을 받지 않습니다. 1:1 문의로 알려주세요.',
    };
  }

  const dateLabel = applicationFieldConfig(application.campaign.campaignType).visitDateShortLabel;
  const currentVisitDate = application.visitDate.toISOString().slice(0, 10);
  if (!canSelfServiceByDate(currentVisitDate)) {
    return {
      ok: false,
      error: `${dateLabel}이 ${SELF_SERVICE_CUTOFF_DAYS}일 이내로 남아 직접 변경할 수 없습니다. 1:1 문의로 알려주세요.`,
    };
  }
  // 새로 고르는 날짜는 신규 신청과 같은 하한(오늘 + 4일)을 통과해야 한다 — 막지
  // 않으면 신청으로는 못 고르는 임박 일정을 변경으로 잡을 수 있다.
  if (!isApplicableDate(input.visitDate)) {
    return {
      ok: false,
      error: `변경할 ${dateLabel}은 ${earliestApplicableDate()} 이후로 선택해주세요.`,
    };
  }

  // 캠페인의 이용 가능 기간·불가일은 변경 요청에도 그대로 적용된다 — 신청 때만
  // 막고 변경으로 우회할 수 있으면 제약이 아니다.
  const windowError = validateVisitDateInWindow(
    input.visitDate,
    visitWindowFromColumns(application.campaign),
    dateLabel,
  );
  if (windowError) return { ok: false, error: windowError };

  const collectsApplicantTime = application.campaign.collectsApplicantTime;
  if (collectsApplicantTime) {
    if (!input.applicantTime) return { ok: false, error: '이용 시간을 입력해주세요.' };
    if (!isValidTimeSlot(input.applicantTime)) {
      return { ok: false, error: '이용 시간은 30분 단위로 선택해주세요.' };
    }
  }

  // 창의 이용일 기본값이 현재 일정이라 그대로 제출될 수 있다. 바뀐 게 없으면
  // 업체 확인을 돌릴 이유도, 1회를 소진할 이유도 없다.
  const sameDate = currentVisitDate === input.visitDate;
  const sameTime =
    !collectsApplicantTime || (input.applicantTime ?? '') === (application.applicantTime ?? '');
  if (sameDate && sameTime) {
    return { ok: false, error: '현재와 다른 일정을 선택해주세요.' };
  }

  // 대기 요청·1회 제한 확인과 접수를 지원건 행 잠금 아래에서 한다. 잠그지 않으면 두 번
  // 누른 요청이 둘 다 "대기 요청 없음"을 보고 대기 요청 2건이 생기고, 둘 다 승인되면 1회
  // 제한을 넘는다. 확인은 잠근 뒤 다시 읽은 원장으로 한다.
  const quotaError = (changes: typeof application.changes): string | null => {
    if (changes.some((c) => c.type === 'schedule_change_request' && c.status === 'pending')) {
      return '이미 접수된 일정 변경 요청이 있습니다. 확인 후 안내드립니다.';
    }
    if (countScheduleChangeQuota(changes) >= SCHEDULE_CHANGE_LIMIT) {
      return `일정 변경은 캠페인당 ${SCHEDULE_CHANGE_LIMIT}회만 신청할 수 있습니다. 1:1 문의로 알려주세요.`;
    }
    return null;
  };
  const early = quotaError(application.changes);
  if (early) return { ok: false, error: early };

  const committed = await runTransition(async (tx) => {
    await lockApplication(tx, application.id, application.status);
    const changes = await tx.applicationChange.findMany({
      where: { applicationId: application.id },
      select: { type: true, status: true, requestedByInfluencer: true },
    });
    const error = quotaError(changes);
    if (error) return error;
    await recordApplicationChange(
      {
        applicationId: application.id,
        type: 'schedule_change_request',
        status: 'pending',
        before: { visitDate: currentVisitDate, applicantTime: application.applicantTime },
        after: {
          visitDate: input.visitDate,
          applicantTime: collectsApplicantTime ? (input.applicantTime ?? null) : null,
        },
        reason,
      },
      tx,
    );
    return null;
  });
  if (!committed.ok) {
    await revalidateForApplication(application.id);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }
  if (committed.value) return { ok: false, error: committed.value };

  await revalidateForApplication(application.id);
  return { ok: true };
}

export interface CancelConfirmedApplicationInput {
  applicationId: string;
  reason: string;
}

// 선정 이후의 참여 취소. 승인 절차 없이 즉시 확정된다 — 자리가 바로 비어야 다른
// 분을 채울 수 있기 때문이다. 매너 온도는 관리자 취소와 같은 규칙을 쓴다
// (mannerScoreDeltaForTransition: 선정됨·참여 확정 → 취소 = -5).
export async function cancelConfirmedApplicationAction(
  input: CancelConfirmedApplicationInput,
): Promise<ApplicationChangeResult> {
  const profile = await requireProfile();

  const reason = input.reason.trim();
  if (!reason) return { ok: false, error: '취소 사유를 입력해주세요.' };
  if (reason.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('취소 사유', REASON_MAX_LENGTH) };
  }

  const application = await prisma.application.findFirst({
    where: { id: input.applicationId, influencerId: profile.id },
    select: {
      id: true,
      status: true,
      visitDate: true,
      applicantTime: true,
      influencerId: true,
      // 「확정 이후 취소」 판정. 상태 이름으로 가르지 않는 이유는 기자단이 확정 즉시
      // awaiting_return이 되어 confirmed에 머물지 않기 때문이다 — 자가 확정·관리자
      // 대행 확정이 공유하는 단일 관문(confirmationUpdate)이 찍는 이 값이 두 흐름을
      // 한 번에 덮는다.
      confirmedAt: true,
      // 기자단은 확정 즉시 리턴 대기라 상태만으로는 취소 가능 구간을 알 수 없다.
      campaign: { select: { campaignType: true, paidArticleFee: true } },
    },
  });
  if (!application) return { ok: false, error: '신청 내역을 찾을 수 없습니다.' };
  if (
    !selfServiceActions(application.status, application.campaign.campaignType).includes(
      'participation_cancel',
    )
  ) {
    return { ok: false, error: '지금은 취소할 수 없는 상태입니다.' };
  }
  if (!canSelfServiceByDate(application.visitDate.toISOString().slice(0, 10))) {
    const dateLabel = applicationFieldConfig(application.campaign.campaignType).visitDateShortLabel;
    return {
      ok: false,
      error: `${dateLabel}이 ${SELF_SERVICE_CUTOFF_DAYS}일 이내로 남아 직접 취소할 수 없습니다. 1:1 문의로 알려주세요.`,
    };
  }
  if (
    !canTransition(
      application.status,
      'cancelled',
      application.campaign.campaignType,
      campaignPaysFee(application.campaign),
    )
  ) {
    return { ok: false, error: '취소할 수 없는 상태입니다.' };
  }

  const scoreEvent = mannerScoreDeltaForTransition(application.status, 'cancelled');

  const committed = await runTransition(async (tx) => {
    // 같은 취소를 두 번 누르면 감점·원장·관리자 알림이 두 번 나가던 자리다.
    await claimApplicationStatus(tx, application.id, application.status, { status: 'cancelled' });
    const applied = await applyMannerDelta(tx, application.influencerId, scoreEvent?.delta ?? 0);
    await recordApplicationChange(
      {
        applicationId: application.id,
        type: 'participation_cancel',
        status: 'approved',
        before: {
          // 취소 철회가 되돌릴 상태 — 이 종류는 selected·confirmation_review·
          // confirmed·in_progress·awaiting_return 어디서든 오므로 스냅샷이 유일한 근거다.
          status: application.status,
          visitDate: application.visitDate.toISOString().slice(0, 10),
          applicantTime: application.applicantTime,
        },
        reason,
        // 실제 적용분을 남긴다 — clamp에 걸려 깎였으면 철회도 그만큼만 되돌린다.
        mannerDelta: applied !== 0 ? applied : undefined,
      },
      tx,
    );
    await voidPendingScheduleChanges(application.id, tx);
  });
  if (!committed.ok) {
    await revalidateForApplication(application.id);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  // 관리자에게 이 취소는 **자리가 비었다**는 신호다. 알림톡은 나가지 않고(등록본
  // 문구가 "불이익 없음"이라 본인 취소에 못 쓴다) 도메인 상태도 더 바뀌지 않아,
  // 알리지 않으면 목록을 훑기 전까지 아무도 모른다. 확정 이후 건만 보낸다 —
  // 확정 전(selected) 취소는 아직 자리를 잡아두기만 한 단계다.
  //
  // 트랜잭션 밖이고 실패해도 취소는 유효하다(notify와 같은 방침).
  if (application.confirmedAt) await alertConfirmedCancel(application.id);
  // 예약 현황 시트의 줄을 지우고, 예약 요청이 이미 나간 건이면 담당자에게 「예약 취소」를
  // 보낸다. 사유는 싣지 않는다.
  await onReservationCancelled(application.id, 'influencer');

  await revalidateForApplication(application.id);
  return { ok: true };
}

// 검토 대기 단계의 신청 취소. 심사 전이라 매너 온도에 손대지 않는다
// (mannerScoreDeltaForTransition도 pending → cancelled는 null을 준다).
// 이 이력이 남아야 같은 캠페인에 재신청할 수 있다 — reapplyMode 참고.
export async function cancelPendingApplicationAction(
  applicationId: string,
): Promise<ApplicationChangeResult> {
  const profile = await requireProfile();

  const application = await prisma.application.findFirst({
    where: { id: applicationId, influencerId: profile.id },
    select: {
      id: true,
      status: true,
      campaign: { select: { campaignType: true, paidArticleFee: true } },
    },
  });
  if (!application) return { ok: false, error: '신청 내역을 찾을 수 없습니다.' };
  if (application.status !== 'pending') {
    return { ok: false, error: '검토 대기 상태에서만 취소할 수 있습니다.' };
  }
  if (
    !canTransition(
      application.status,
      'cancelled',
      application.campaign.campaignType,
      campaignPaysFee(application.campaign),
    )
  ) {
    return { ok: false, error: '취소할 수 없는 상태입니다.' };
  }

  const committed = await runTransition(async (tx) => {
    // 관리자 선정과 겹치면 한쪽만 반영한다 — 선정 알림톡이 나간 건이 취소로 덮이지 않게.
    await claimApplicationStatus(tx, application.id, application.status, { status: 'cancelled' });
    await recordApplicationChange(
      {
        applicationId: application.id,
        type: 'application_cancel',
        status: 'approved',
        // 취소 철회가 되돌릴 상태. 이 단계는 언제나 pending이지만 값을 고정으로
        // 적지 않고 실제 상태를 담는다 — 스냅샷은 "그때 무엇이었는지"의 기록이다.
        before: { status: application.status },
      },
      tx,
    );
  });
  if (!committed.ok) {
    await revalidateForApplication(application.id);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  await revalidateForApplication(application.id);
  return { ok: true };
}

export interface UpdateConfirmationAnswersInput {
  applicationId: string;
  confirmationAnswers: unknown;
}

// 확정 정보 수정 — **본인**. 확정 창에서 낸 값을 나중에 고친다(배송지 오타 등).
//
// 3일 컷오프를 걸지 않는다: 그 보호는 업체 일정을 흔드는 동작(일정 변경·참여 취소)에
// 대한 것이고, 확정 정보 보완은 오히려 임박했을 때 더 필요하다.
export async function updateConfirmationAnswersAction(
  input: UpdateConfirmationAnswersInput,
): Promise<ApplicationChangeResult> {
  const profile = await requireProfile();

  // 소유권을 조회 조건으로 건다 — 남의 신청 id로는 아무것도 할 수 없다.
  const application = await prisma.application.findFirst({
    where: { id: input.applicationId, influencerId: profile.id },
    select: {
      id: true,
      status: true,
      influencerId: true,
      confirmationAnswers: true,
      confirmationReviewStatus: true,
      campaign: { select: { extraConfirmationFields: true } },
    },
  });
  if (!application) return { ok: false, error: '신청 내역을 찾을 수 없습니다.' };
  if (!canEditConfirmationAnswers(application.status, 'influencer')) {
    return { ok: false, error: '지금은 확정 정보를 수정할 수 없습니다.' };
  }

  return saveConfirmationAnswers({
    application,
    raw: input.confirmationAnswers,
    // 채우라고 띄운 폼이므로 본인 저장은 부분 저장을 허용하지 않는다.
    enforceRequired: true,
    actor: null,
  });
}

// 확정 정보 수정 — **관리자·입점사**. 관리자가 대신 확정해 준 건은 필수 검사를
// 건너뛰었으므로 값이 비어 있고, 그걸 여기서 채운다(전화로 받아 적는 게 실제 운영).
export async function updateApplicationConfirmationAnswersAction(
  input: UpdateConfirmationAnswersInput,
): Promise<ApplicationChangeResult> {
  // 관리자 전용 — 확정 정보 박스는 입점사에게 보이지 않는다(features.md「관리자는 검수
  // 단계까지」). 입점사가 쓸 수 있으면 읽기만 막고 쓰기는 열어 둔 셈이 된다.
  const profile = await requireAdmin();

  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: {
      id: true,
      status: true,
      influencerId: true,
      confirmationAnswers: true,
      confirmationReviewStatus: true,
      campaign: { select: { brandId: true, extraConfirmationFields: true } },
    },
  });
  if (!application) return { ok: false, error: '신청 내역을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, { brandId: application.campaign.brandId })) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  if (!canEditConfirmationAnswers(application.status, 'admin')) {
    return { ok: false, error: '지금은 확정 정보를 수정할 수 없습니다.' };
  }

  return saveConfirmationAnswers({
    application,
    raw: input.confirmationAnswers,
    // 전화로 일부만 받아 적는 상황이 실제 운영이다. 형식·길이·개수·MIME은 그대로 검사한다.
    enforceRequired: false,
    actor: { id: profile.id, name: profile.name },
  });
}

// 두 수정 경로의 공통 본체. 재검증 관용구 + 이력 기록이 한 곳에 있어야 규칙이 갈리지 않는다.
async function saveConfirmationAnswers(args: {
  application: {
    id: string;
    status: ApplicationStatus;
    influencerId: string;
    confirmationAnswers: unknown;
    confirmationReviewStatus: ConfirmationReviewStatus | null;
    campaign: { extraConfirmationFields: unknown };
  };
  raw: unknown;
  enforceRequired: boolean;
  // null이면 본인이 한 일이다(이력의 actor 규약).
  actor: { id: string; name: string } | null;
}): Promise<ApplicationChangeResult> {
  const { application } = args;
  const fields = parseExtraApplicationFields(application.campaign.extraConfirmationFields);
  const drafts = extraAnswerDrafts(
    fields,
    // **기준이 profile.id가 아니라 지원자다** — 관리자가 대신 올린 파일도 지원자
    // 폴더에 들어가므로, 여기서 profile.id로 거르면 방금 올린 파일이 조용히 버려진다.
    retainOwnedExtraAnswerFiles(parseExtraApplicationAnswers(args.raw), application.influencerId),
  );
  const error = validateExtraApplicationAnswers(fields, drafts, (f) => f.label.ko, {
    enforceRequired: args.enforceRequired,
  });
  if (error) return { ok: false, error };

  const next = toExtraApplicationAnswers(fields, drafts);
  const prior = parseExtraApplicationAnswers(application.confirmationAnswers);

  // **이 저장이 곧 재제출이다** — 재제출 요청을 받은 건을 본인이 고쳐 내면 검토
  // 대기로 돌아가고, 직전 회차의 사유는 더 이상 안내할 내용이 아니라 지운다.
  // 별도 재제출 액션을 두지 않는 이유: 인플루언서가 하는 일이 「확정 정보 수정」과
  // 한 글자도 다르지 않아, 창을 나누면 같은 폼이 둘이 된다.
  //
  // 관리자 저장(actor != null)은 되돌리지 않는다 — 관리자가 직접 값을 고쳤다면 그
  // 판단으로 승인하면 되고, 자기 수정으로 자기 검토 대기를 만들 이유가 없다.
  const resubmits = args.actor === null && application.confirmationReviewStatus === 'rejected';

  // 읽은 상태·하위 상태 그대로일 때만 쓴다(lib/application-transition.ts). 관리자가 막
  // 승인한 건에 늦게 도착한 본인 수정이 승인되지 않은 답변을 덮어쓰거나, 재제출로
  // 하위 상태를 submitted로 되돌리는 것을 막는다.
  const committed = await runTransition(async (tx) => {
    await claimApplicationStatus(
      tx,
      application.id,
      application.status,
      {
        confirmationAnswers: next as unknown as Prisma.InputJsonValue,
        // 답변 버전을 새로 찍는다 — 이 저장 전에 검토 창을 연 검토자의 판정은 거절된다.
        confirmationAnswersAt: new Date(),
        ...(resubmits
          ? {
              confirmationReviewStatus: 'submitted' as const,
              confirmationReviewNote: null,
              confirmationReviewedAt: null,
            }
          : {}),
      },
      { confirmationReviewStatus: application.confirmationReviewStatus },
    );
    await recordApplicationChange(
      {
        applicationId: application.id,
        type: 'confirmation_edit',
        status: 'approved',
        before: { confirmationAnswers: prior },
        after: { confirmationAnswers: next },
        ...(args.actor ? { actor: args.actor } : {}),
      },
      tx,
    );
  });
  if (!committed.ok) {
    await revalidateForApplication(application.id);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  await revalidateForApplication(application.id);
  return { ok: true };
}
