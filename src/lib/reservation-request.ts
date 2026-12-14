import type { Prisma } from '@prisma/client';

import {
  formatReservationDateTime,
  hasLiveReservation,
  RESERVATION_AUTO_CHANGE_STATUSES,
  reservationHeadcount,
  type ReservationCancelledBy,
  type ReservationMessageEntry,
  type ReservationMessageKind,
  type ReservationMessageStatus,
  type ReservationScheduleSnapshot,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import { writeReservationRecord } from '@/lib/reservation-lark-record';
import {
  queueReservationSheetDelete,
  restoreReservationSheetRow,
  syncReservationSheetRow,
} from '@/lib/reservation-sheet';

// 예약 요청 원장 — 요청·변경·취소를 만들고 Lark 예약 문서(Base 「캠페인허브_예약요청」)에
// 반영한 결과를 기록한다(2026-11-19 요청, 11-30 Base 전환).
//
// 흐름은 셋이다.
//   예약 요청 — 운영자가 참여 확정 건을 [검수 완료]하면 나간다(actions/reservation-requests.ts).
//   예약 변경 — 요청이 나간 뒤 이용 일시가 바뀌면 나간다(notifyReservationChange). 참여
//              확정·체험 진행 중은 자동, 리턴 대기는 운영자가 버튼으로 보낸다(held).
//   예약 취소 — 요청이 나간 뒤 지원이 취소되면 자동으로 나간다(onReservationCancelled).
//
// 「나간다」는 Base 레코드에 반영한다는 뜻이다. 채널 알림은 레코드가 생기거나 바뀔 때
// Base 자동화가 보낸다 — 예전에는 Lark 앱이 운영방에 카드를 직접 보냈다(2026-11-30
// 운영팀 요청으로 폐지). 레코드에 무엇을 어떻게 쓰는지는 reservation-lark-record.ts.
//
// 판정(언제 보내나)은 domain/reservation.ts. 예약 현황 시트 기록은 reservation-sheet.ts가
// 맡고, 취소·철회 때 시트 쪽도 여기서 함께 부른다.

export function toReservationEntry(row: {
  id: string;
  kind: ReservationMessageKind;
  status: ReservationMessageStatus;
  managerId: string | null;
  managerName: string | null;
  note: string | null;
  error: string | null;
  sentAt: Date | null;
  attemptedAt: Date;
  createdAt: Date;
  actorName: string | null;
}): ReservationMessageEntry {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    managerId: row.managerId ?? undefined,
    managerName: row.managerName ?? undefined,
    note: row.note ?? undefined,
    error: row.error ?? undefined,
    sentAt: row.sentAt?.toISOString(),
    attemptedAt: row.attemptedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    actorName: row.actorName ?? undefined,
  };
}

// 원장을 판정용으로 읽을 때의 select. 최신순으로 읽는다.
export const RESERVATION_ENTRY_SELECT = {
  id: true,
  kind: true,
  status: true,
  managerId: true,
  managerName: true,
  note: true,
  error: true,
  sentAt: true,
  attemptedAt: true,
  createdAt: true,
  actorName: true,
} satisfies Prisma.ReservationMessageSelect;

export type DeliverResult =
  | { ok: true; status: ReservationMessageStatus; error?: string }
  | { ok: false; error: string };

// 원장 한 줄을 (다시) Lark 예약 문서에 반영한다. 시도 결과를 그 행에 기록하고 돌려준다.
//
// 「담당자」 칸에 넣을 사람:
//   예약 요청 — 캠페인의 **지금** 담당자. 미지정이면 쓰지 않고 unassigned로 남긴다
//              (담당자를 지정한 뒤 [다시 보내기]로 쓴다). 자동화 알림이 담당자를 부르므로
//              담당자 없는 레코드는 만들지 않는다.
//   변경·취소 — 행에 박아 둔 담당자(그 예약을 받은 사람). 생성 시점에 정해진다. 담당자를
//              지운 기록이면 칸을 그대로 둔다.
//
// 예외를 던지지 않는다. 호출부가 상태 전이·일정 변경 뒤에 부르므로 이것이 실패했다고
// 본 작업이 되돌아가면 안 된다.
export async function deliverReservationMessage(
  messageId: string,
  actor?: { id: string; name: string },
): Promise<DeliverResult> {
  try {
    const msg = await prisma.reservationMessage.findUnique({
      where: { id: messageId },
      select: {
        id: true,
        kind: true,
        status: true,
        managerName: true,
        manager: { select: { id: true, name: true, larkOpenId: true } },
        application: {
          select: {
            id: true,
            campaign: {
              select: {
                reservationOptOut: true,
                reservationManager: {
                  select: { id: true, name: true, larkOpenId: true, active: true },
                },
              },
            },
          },
        },
      },
    });
    if (!msg) return { ok: false, error: '예약 요청 기록을 찾을 수 없습니다.' };
    if (msg.status === 'voided') return { ok: false, error: '기록하지 않기로 한 요청입니다.' };

    const app = msg.application;
    const now = new Date();
    const actorFields = actor ? { actorId: actor.id, actorName: actor.name } : {};

    if (msg.kind === 'request' && app.campaign.reservationOptOut) {
      return { ok: false, error: '「예약 요청 안 함」으로 지정된 캠페인입니다.' };
    }
    // 요청은 캠페인의 지금 담당자(사용 중인 사람만), 변경·취소는 행에 박힌 담당자.
    const campaignManager = app.campaign.reservationManager?.active
      ? app.campaign.reservationManager
      : null;
    const target =
      msg.kind === 'request'
        ? campaignManager
        : msg.manager
          ? { ...msg.manager }
          : msg.managerName
            ? { id: null, name: msg.managerName, larkOpenId: null }
            : null;
    if (!target) {
      await prisma.reservationMessage.update({
        where: { id: msg.id },
        data: {
          status: 'unassigned',
          managerId: null,
          managerName: null,
          error: null,
          attemptedAt: now,
          ...actorFields,
        },
      });
      return { ok: true, status: 'unassigned' };
    }

    const res = await writeReservationRecord({
      applicationId: app.id,
      messageId: msg.id,
      kind: msg.kind,
      managerOpenId: target.larkOpenId,
    });

    const managerFields = { managerId: target.id, managerName: target.name };
    await prisma.reservationMessage.update({
      where: { id: msg.id },
      data: res.ok
        ? {
            status: 'sent',
            ...managerFields,
            error: null,
            sentAt: now,
            attemptedAt: now,
            ...actorFields,
          }
        : {
            status: 'failed',
            ...managerFields,
            error: res.error,
            attemptedAt: now,
            ...actorFields,
          },
    });
    // 참여자 이름·연락처는 로그에 남기지 않는다(CLAUDE.md §개인정보).
    if (!res.ok) {
      console.error('[lark-base] 예약 레코드 기록 실패', {
        messageId,
        kind: msg.kind,
        error: res.error,
      });
      return { ok: true, status: 'failed', error: res.error };
    }
    return { ok: true, status: 'sent' };
  } catch (error) {
    console.error('[lark-base] 예약 레코드 기록 예외', { messageId, error });
    return { ok: false, error: '예약 요청을 기록하지 못했습니다.' };
  }
}

async function loadEntries(applicationId: string): Promise<ReservationMessageEntry[]> {
  const rows = await prisma.reservationMessage.findMany({
    where: { applicationId },
    orderBy: { createdAt: 'desc' },
    select: RESERVATION_ENTRY_SELECT,
  });
  return rows.map(toReservationEntry);
}

// 예약을 쥔 담당자 — 마지막으로 실제 발송된 예약 요청의 담당자.
function liveReservationManager(
  entries: readonly ReservationMessageEntry[],
): { managerId: string | null; managerName: string } | null {
  if (!hasLiveReservation(entries)) return null;
  const request = entries.find((e) => e.kind === 'request' && e.status === 'sent');
  if (!request?.managerName) return null;
  return { managerId: request.managerId ?? null, managerName: request.managerName };
}

// 예약 요청이 나간 건의 이용 일시가 바뀌었을 때 「예약 변경」 카드를 만든다.
// 일정을 바꾼 액션이 커밋한 **뒤에** 부른다 — after는 그 시점의 지원건 값이다.
// 요청이 아직 안 나갔거나(실패·미지정·검수 전) 이미 취소 카드를 만든 건은 조용히 넘어간다.
//
// 참여 확정·체험 진행 중이면 바로 보낸다. 리턴 대기면 보내지 않고 held로 남겨 운영자가
// [예약 변경 보내기]로 보낸다(2026-11-20 운영팀 결정). 보내기 전에 또 바뀌면 같은 held
// 카드의 「후」만 고친다 — 담당자에게는 처음 값 → 마지막 값 한 장이 간다.
//
// best-effort — 예외를 던지지 않는다(alertConfirmedCancel과 같은 방침).
export async function notifyReservationChange(
  applicationId: string,
  before: { visitDate: string; applicantTime: string | null },
): Promise<void> {
  try {
    const entries = await loadEntries(applicationId);
    const manager = liveReservationManager(entries);
    if (!manager) return;

    const app = await prisma.application.findUnique({
      where: { id: applicationId },
      select: {
        status: true,
        visitDate: true,
        applicantTime: true,
        numAdults: true,
        numChildren: true,
        reservationSheetRow: {
          select: { numAdults: true, numChildren: true, numInfants: true },
        },
      },
    });
    if (!app) return;

    // 일정 변경은 인원을 바꾸지 않는다 — 전후에 같은 예약 인원을 싣는다.
    const headcount = reservationHeadcount(app, app.reservationSheetRow);
    const after: ReservationScheduleSnapshot = {
      visitDate: app.visitDate.toISOString().slice(0, 10),
      applicantTime: app.applicantTime,
      ...headcount,
    };
    const beforeSnapshot: ReservationScheduleSnapshot = { ...before, ...headcount };

    const auto = RESERVATION_AUTO_CHANGE_STATUSES.includes(app.status);
    const held = entries.find((e) => e.status !== 'voided');
    if (!auto && held?.kind === 'change' && held.status === 'held') {
      await prisma.reservationMessage.update({
        where: { id: held.id },
        data: { after: { ...after }, attemptedAt: new Date() },
      });
      return;
    }
    if (formatReservationDateTime(beforeSnapshot) === formatReservationDateTime(after)) return;

    const created = await prisma.reservationMessage.create({
      data: {
        applicationId,
        kind: 'change',
        // 자동이면 발송 전 자리값(deliverReservationMessage가 결과로 덮는다), 아니면 대기.
        status: auto ? 'failed' : 'held',
        ...manager,
        before: { ...beforeSnapshot },
        after: { ...after },
        attemptedAt: new Date(),
      },
      select: { id: true },
    });
    if (auto) await deliverReservationMessage(created.id);
  } catch (error) {
    console.error('[lark] 예약 변경 카드 예외', { applicationId, error });
  }
}

// 지원이 취소됐다. 취소 액션이 커밋한 뒤에 부른다.
//   · 예약 현황 시트에서 그 줄을 지운다(올린 적이 있으면)
//   · 예약 요청이 나간 건이면 「예약 취소」 카드를 보낸다. 사유는 싣지 않는다(자유 입력).
//     (예약 문서 레코드가 「취소」로 바뀌고 자동화가 알린다)
//
// best-effort — 예외를 던지지 않는다.
export async function onReservationCancelled(
  applicationId: string,
  cancelledBy: ReservationCancelledBy,
): Promise<void> {
  try {
    await queueReservationSheetDelete(applicationId);
    await syncReservationSheetRow(applicationId);
  } catch (error) {
    console.error('[reservation-sheet] 취소 줄 삭제 예외', { applicationId, error });
  }

  try {
    const manager = liveReservationManager(await loadEntries(applicationId));
    if (!manager) return;

    const created = await prisma.reservationMessage.create({
      data: {
        applicationId,
        kind: 'cancel',
        status: 'failed',
        ...manager,
        // 카드의 「취소 구분」. 일정 스냅샷이 아니라 이 값만 담는다.
        after: { cancelledBy },
        attemptedAt: new Date(),
      },
      select: { id: true },
    });
    await deliverReservationMessage(created.id);
  } catch (error) {
    console.error('[lark] 예약 취소 카드 예외', { applicationId, error });
  }
}

// 취소가 철회됐다(revertTerminalStatusAction). 예약 취소 카드가 **나가기 전**이었다면
// 담당자는 취소를 모르는 채 예약을 그대로 쥐고 있다 — 그 카드를 무효로 하고 지우려던
// 시트 줄도 되살린다. 반영에 실패한 카드라 레코드는 「취소」로 바뀌지 않았다. 카드가
// 이미 나갔으면 아무것도 하지 않는다: 예약은 취소된 것이고, 운영자가 [검수 완료]로 다시 맡긴다(자동으로 다시 보내지 않는다 — 운영팀 결정).
//
// best-effort — 예외를 던지지 않는다.
export async function reconcileReservationAfterRestore(applicationId: string): Promise<void> {
  try {
    const latest = (await loadEntries(applicationId)).find((e) => e.status !== 'voided');
    if (!latest || latest.kind !== 'cancel' || latest.status === 'sent') return;

    await prisma.reservationMessage.updateMany({
      where: { id: latest.id, status: latest.status },
      data: { status: 'voided', error: null },
    });
    await restoreReservationSheetRow(applicationId);
    await syncReservationSheetRow(applicationId);
  } catch (error) {
    console.error('[lark] 취소 철회 정리 예외', { applicationId, error });
  }
}
