'use server';

import { requireAdmin } from '@/lib/auth';
import {
  CITY_LABEL,
  latestReservationRequest,
  RESERVATION_ACTIVITY_NAME_MAX_LENGTH,
  RESERVATION_HEADCOUNT_MAX,
  RESERVATION_ITEM_NAME_MAX_LENGTH,
  RESERVATION_NOTE_MAX_LENGTH,
  RESERVATION_SHEET_CATEGORIES,
  reservationHeadcount,
  reservationState,
  type ReservationMessageStatus,
  type ReservationSheetCategory,
} from '@/lib/domain';
import { extractNaverBlogId, fetchNaverBlogNickname } from '@/lib/naver-blog';
import { prisma } from '@/lib/prisma';
import {
  RESERVATION_LARK_ENTRY_SELECT,
  toReservationLarkEntry,
} from '@/lib/reservation-lark-record';
import {
  deliverReservationMessage,
  RESERVATION_ENTRY_SELECT,
  toReservationEntry,
} from '@/lib/reservation-request';
import {
  isReservationSheetConfigured,
  queueReservationSheetInsert,
  RESERVATION_SHEET_ENTRY_SELECT,
  syncReservationSheetRow,
  toReservationSheetEntry,
} from '@/lib/reservation-sheet';

import { revalidateAdminArea } from './revalidate';

// 예약 요청 [검수 완료]·[다시 보내기]. **관리자 전용**(requireAdmin) — 예약 담당자에게
// 일을 맡기는 것은 운영팀 업무이고, 입점사는 이 원장을 읽지도 못한다(DTO에서 뺀다).
//
// [검수 완료]는 두 가지를 한다: 예약 현황 시트에 한 줄을 올리고(reservation-sheet.ts),
// 운영방에 예약 요청 카드를 보낸다(reservation-request.ts). 카드는 「예약 요청 안
// 함」 캠페인이거나 담당자가 이미 예약을 쥐고 있으면(취소 카드가 나가기 전에 철회된 건)
// 보내지 않는다.
//
// 발송 결과(성공·실패·미지정)는 ok:true로 돌려준다 — 요청 자체는 처리됐고 결과는 원장에
// 남았다. 화면은 status로 토스트 문구를 고른다. ok:false는 처리 자체를 하지 않은 경우다.

async function loadForReservation(applicationId: string) {
  return prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      id: true,
      status: true,
      visitDate: true,
      applicantTime: true,
      numAdults: true,
      numChildren: true,
      reservationReviewedAt: true,
      influencer: { select: { name: true, influencer: { select: { blogUrl: true } } } },
      campaign: {
        select: {
          titleKo: true,
          city: true,
          campaignType: true,
          reservationOptOut: true,
          reservationManager: { select: { name: true, active: true } },
          reservationSheetCategory: true,
          deletedAt: true,
        },
      },
      reservationMessages: { orderBy: { createdAt: 'desc' }, select: RESERVATION_ENTRY_SELECT },
      reservationSheetRow: {
        select: {
          ...RESERVATION_SHEET_ENTRY_SELECT,
          activityName: true,
          category: true,
          itemName: true,
          numAdults: true,
          numChildren: true,
          numInfants: true,
        },
      },
      reservationLarkRecord: { select: RESERVATION_LARK_ENTRY_SELECT },
    },
  });
}
type LoadedApplication = NonNullable<Awaited<ReturnType<typeof loadForReservation>>>;

function stateOf(app: LoadedApplication) {
  return reservationState({
    campaignType: app.campaign.campaignType,
    managerAssigned: Boolean(app.campaign.reservationManager?.active),
    optedOut: app.campaign.reservationOptOut,
    status: app.status,
    reviewedAt: app.reservationReviewedAt?.toISOString(),
    entriesNewestFirst: app.reservationMessages.map(toReservationEntry),
    sheet: app.reservationSheetRow ? toReservationSheetEntry(app.reservationSheetRow) : undefined,
    lark: app.reservationLarkRecord ? toReservationLarkEntry(app.reservationLarkRecord) : undefined,
  });
}

// ── [검수 완료] 창의 초기값 ──────────────────────────────────────────────────

export interface ReservationReviewDraft {
  // 보기만 하는 칸(우리 데이터). 고치려면 이용 정보 탭·회원 정보에서 고친다.
  visitDate: string; // YYYY-MM-DD
  applicantTime: string | null;
  participantName: string;
  region: string;
  // 신청 인원(참고용 — 참여자가 낸 값이라 바꾸지 않는다).
  appliedAdults: number;
  appliedChildren: number;
  // 창에서 고치는 칸의 초기값. 인원은 예약 인원(시트·카드에 쓰는 값)이다.
  activityName: string;
  category: ReservationSheetCategory | null;
  itemName: string;
  numAdults: number;
  numChildren: number;
  numInfants: number;
  note: string;
  // 확인 창 안내 문구용.
  sendsRequest: boolean;
  managerLabel: string | null; // 지정된 담당자 이름(「예약 요청 안 함」·미지정이면 null)
  managerMissing: boolean;
  optedOut: boolean;
  rereview: boolean;
  sheetConfigured: boolean;
}

export type ReservationReviewDraftResult =
  | { ok: true; draft: ReservationReviewDraft }
  | { ok: false; error: string };

export async function getReservationReviewDraftAction(input: {
  applicationId: string;
}): Promise<ReservationReviewDraftResult> {
  await requireAdmin();
  const app = await loadForReservation(input.applicationId);
  if (!app || app.campaign.deletedAt) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  const state = stateOf(app);
  if (!state?.reviewable) return { ok: false, error: '검수할 수 있는 상태가 아닙니다.' };

  const previousRow = state.rereview ? app.reservationSheetRow : null;
  let activityName = previousRow?.activityName ?? '';
  if (!previousRow) {
    // 활동명 = 블로그 닉네임(운영팀 결정). 못 읽으면 빈칸 — 운영자가 적거나 비워 둔다.
    const blogId = extractNaverBlogId(app.influencer.influencer?.blogUrl ?? '');
    activityName = (blogId ? await fetchNaverBlogNickname(blogId) : null) ?? '';
  }
  const manager = app.campaign.reservationManager?.active ? app.campaign.reservationManager : null;
  const previousRequest = latestReservationRequest(app.reservationMessages.map(toReservationEntry));

  return {
    ok: true,
    draft: {
      visitDate: app.visitDate.toISOString().slice(0, 10),
      applicantTime: app.applicantTime,
      participantName: app.influencer.name,
      region: CITY_LABEL[app.campaign.city],
      appliedAdults: app.numAdults,
      appliedChildren: app.numChildren,
      activityName,
      category: previousRow?.category ?? app.campaign.reservationSheetCategory,
      itemName: previousRow?.itemName ?? app.campaign.titleKo,
      // 다시 검수하면 지난번 예약 인원, 처음이면 신청 인원(유아 0)으로 시작한다.
      ...reservationHeadcount(app, previousRow),
      note: state.rereview ? (previousRequest?.note ?? '') : '',
      sendsRequest: state.reviewSendsRequest,
      managerLabel: manager?.name ?? null,
      managerMissing: state.managerMissing,
      optedOut: state.optedOut,
      rereview: state.rereview,
      sheetConfigured: isReservationSheetConfigured(),
    },
  };
}

// ── [검수 완료] ──────────────────────────────────────────────────────────────

export type ReservationReviewResult =
  | {
      ok: true;
      // 카드를 보냈다면 그 결과. 보내지 않는 건(「예약 요청 안 함」 등)은 없다.
      messageStatus?: ReservationMessageStatus;
      // 시트에 바로 올랐는가. false면 대기 — 크론이 다시 시도한다.
      sheetSynced: boolean;
    }
  | { ok: false; error: string };

export async function completeReservationReviewAction(input: {
  applicationId: string;
  // 운영자가 창에 직접 적은 특이사항. 비우면 카드에 「없음」으로 나간다.
  note?: string;
  activityName?: string;
  category: ReservationSheetCategory;
  itemName: string;
  // 예약 인원. 신청 인원과 달라도 된다(소아 → 유아 등). 신청 기록은 바꾸지 않는다.
  numAdults: number;
  numChildren: number;
  numInfants: number;
}): Promise<ReservationReviewResult> {
  const profile = await requireAdmin();

  const note = input.note?.trim() ?? '';
  const activityName = input.activityName?.trim() ?? '';
  const itemName = input.itemName.trim();
  if (note.length > RESERVATION_NOTE_MAX_LENGTH) {
    return { ok: false, error: `특이사항은 ${RESERVATION_NOTE_MAX_LENGTH}자 이내로 입력해주세요.` };
  }
  if (activityName.length > RESERVATION_ACTIVITY_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `활동명은 ${RESERVATION_ACTIVITY_NAME_MAX_LENGTH}자 이내로 입력해주세요.`,
    };
  }
  if (!itemName) return { ok: false, error: '품목을 입력해주세요.' };
  if (itemName.length > RESERVATION_ITEM_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `품목은 ${RESERVATION_ITEM_NAME_MAX_LENGTH}자 이내로 입력해주세요.`,
    };
  }
  if (!RESERVATION_SHEET_CATEGORIES.includes(input.category)) {
    return { ok: false, error: '카테고리를 선택해주세요.' };
  }
  const inRange = (n: number, min: number) =>
    Number.isInteger(n) && n >= min && n <= RESERVATION_HEADCOUNT_MAX;
  // 성인은 최소 1명(신청자 본인) — 신청 규칙(application.ts)과 같다.
  if (
    !inRange(input.numAdults, 1) ||
    !inRange(input.numChildren, 0) ||
    !inRange(input.numInfants, 0)
  ) {
    return { ok: false, error: '인원을 다시 선택해주세요.' };
  }

  const app = await loadForReservation(input.applicationId);
  if (!app || app.campaign.deletedAt) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  const state = stateOf(app);
  if (!state?.reviewable) return { ok: false, error: '이미 검수 완료된 건입니다.' };

  // 중복 방지 — 검수 시각을 읽은 값 그대로일 때만 갱신해 선점한 쪽만 진행한다. 두 운영자가
  // 동시에 눌러도 한 번만 나간다. 상태도 함께 걸어 그 사이 취소된 건을 잡지 않는다.
  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    const claimed = await tx.application.updateMany({
      where: { id: app.id, status: app.status, reservationReviewedAt: app.reservationReviewedAt },
      data: { reservationReviewedAt: now },
    });
    if (claimed.count === 0) return null;

    await queueReservationSheetInsert(tx, app.id, {
      activityName: activityName || null,
      category: input.category,
      itemName,
      numAdults: input.numAdults,
      numChildren: input.numChildren,
      numInfants: input.numInfants,
    });
    if (!state.reviewSendsRequest) return { messageId: null };
    const message = await tx.reservationMessage.create({
      data: {
        applicationId: app.id,
        kind: 'request',
        // 발송 전 자리값. deliverReservationMessage가 결과로 덮는다.
        status: 'failed',
        note: note || null,
        attemptedAt: now,
        actorId: profile.id,
        actorName: profile.name,
      },
      select: { id: true },
    });
    return { messageId: message.id };
  });
  if (!created) return { ok: false, error: '이미 검수 완료된 건입니다.' };

  await syncReservationSheetRow(app.id);
  const delivered = created.messageId
    ? await deliverReservationMessage(created.messageId, { id: profile.id, name: profile.name })
    : null;
  const sheet = await prisma.reservationSheetRow.findUnique({
    where: { applicationId: app.id },
    select: { status: true },
  });

  await revalidateAdminArea();
  return {
    ok: true,
    // 발송 중 예외는 원장에 「실패」로 남아 있다 — [다시 보내기]로 보낸다.
    messageStatus: delivered ? (delivered.ok ? delivered.status : 'failed') : undefined,
    sheetSynced: sheet?.status === 'synced',
  };
}

// ── [다시 보내기] ────────────────────────────────────────────────────────────

export type ReservationActionResult =
  | { ok: true; status: ReservationMessageStatus; error?: string }
  | { ok: false; error: string };

// 마지막 카드가 보내지지 않은 채(실패·미지정·리턴 대기의 변경 대기) 남아 있으면 그 카드를
// 보낸다(domain의 ReservationResendPlan).
export async function resendReservationMessageAction(input: {
  applicationId: string;
}): Promise<ReservationActionResult> {
  const profile = await requireAdmin();

  const app = await loadForReservation(input.applicationId);
  if (!app || app.campaign.deletedAt) return { ok: false, error: '신청을 찾을 수 없습니다.' };

  const plan = stateOf(app)?.resend;
  if (!plan) return { ok: false, error: '다시 보낼 메시지가 없습니다.' };
  const message = app.reservationMessages.find((m) => m.id === plan.messageId);
  if (!message) return { ok: false, error: '다시 보낼 메시지가 없습니다.' };

  // 예약 요청 카드는 캠페인의 지금 담당자를 멘션한다. 비어 있으면 시도 기록만 쌓는 대신
  // 바로 알려 준다. 변경·취소 카드는 행에 박힌 담당자를 쓰므로 여기 걸리지 않는다.
  if (plan.kind === 'request' && !app.campaign.reservationManager?.active) {
    return {
      ok: false,
      error: '캠페인에 예약 담당자가 지정되지 않았습니다. 캠페인 수정 화면에서 먼저 지정해 주세요.',
    };
  }

  // 두 번 눌러 같은 카드가 두 장 나가지 않게 — 읽은 시도 시각 그대로일 때만 선점한다.
  const claimed = await prisma.reservationMessage.updateMany({
    where: { id: message.id, status: message.status, attemptedAt: message.attemptedAt },
    data: { attemptedAt: new Date() },
  });
  if (claimed.count === 0) return { ok: false, error: '이미 보내는 중입니다.' };

  const result = await deliverReservationMessage(message.id, {
    id: profile.id,
    name: profile.name,
  });
  await revalidateAdminArea();
  return result;
}
