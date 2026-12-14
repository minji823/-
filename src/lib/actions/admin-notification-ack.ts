'use server';

import { requireAdmin } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { NOTIFIABLE_CHANGE_WHERE } from '@/lib/queries/admin-applications';

import { revalidateAdminArea } from './revalidate';

// 헤더 🔔 「확인완료」. 알림은 DB에 행이 없는 파생 목록이라, 여기서 바뀌는 것은
// **운영자가 봤다는 사실** 하나뿐이다 — 도메인 상태(문의의 답변 여부, 요청의
// 승인 여부, 지원건의 상태)는 건드리지 않는다. 그래서 확인완료한 일감도 원래
// 있던 목록 화면에는 그대로 남는다.

export type AdminNotificationKind = 'confirmed_cancel' | 'schedule_change' | 'inquiry';

export type AckResult = { ok: true } | { ok: false; error: string };

// refId가 종류마다 다른 것을 가리킨다:
//   confirmed_cancel · schedule_change → ApplicationChange.id
//   inquiry                            → Inquiry.id
interface AckTarget {
  kind: AdminNotificationKind;
  refId: string;
}

// **updateMany를 쓴다.** update()는 unique where만 받아 도메인 조건을 실을 수 없고,
// 대상이 없으면 P2025를 던진다. updateMany면 (1) 알림에 실릴 수 있는 건에만 도장이
// 찍히고(임의 uuid로 아무 이력 행에 흔적을 남길 수 없다), (2) 이미 처리된 건에
// 대한 재클릭이 0건 업데이트로 조용히 끝난다(멱등).
export async function ackNotificationAction(target: AckTarget): Promise<AckResult> {
  // 헤더 알림 자체가 운영자 전용이다((admin)/layout.tsx가 role==='admin'일 때만
  // 조회한다). 입점사에게 보이지 않는 것을 지울 권한도 없으므로 requireAdmin이다.
  const profile = await requireAdmin();
  const stamp = { ackedAt: new Date(), ackedById: profile.id };

  await applyAck(target, stamp);
  await revalidateAdminArea();
  return { ok: true };
}

// 실수로 치운 건을 되돌린다. **확정 이후 취소는 ack이 유일한 제거 수단이라**
// 되돌리기가 없으면 오조작이 곧 영구 소실이다(도메인 상태가 더 바뀌지 않아
// 저절로 다시 뜨는 일이 없다).
export async function unackNotificationAction(target: AckTarget): Promise<AckResult> {
  await requireAdmin();
  await applyAck(target, { ackedAt: null, ackedById: null });
  await revalidateAdminArea();
  return { ok: true };
}

type AckStamp = { ackedAt: Date | null; ackedById: string | null };

async function applyAck({ kind, refId }: AckTarget, data: AckStamp): Promise<void> {
  // 되돌리기는 이미 확인된 건이 대상이라 "미확인" 조건을 걸 수 없다. 대신 종류별
  // 도메인 조건(아래)은 그대로 걸어, 엉뚱한 행에 손대지 못하게 한다.
  const undo = data.ackedAt === null;

  switch (kind) {
    case 'confirmed_cancel':
    case 'schedule_change': {
      // 두 종류가 같은 표를 쓰지만 조건이 다르다 — 종류를 섞어 보내도 상대 조건에
      // 걸려 아무것도 바뀌지 않는다.
      const scope =
        kind === 'schedule_change'
          ? NOTIFIABLE_CHANGE_WHERE
          : ({ type: 'participation_cancel', status: 'approved', actorId: null } as const);
      await prisma.applicationChange.updateMany({
        where: {
          ...scope,
          id: refId,
          // 되돌릴 때는 확인 조건을 뒤집는다. NOTIFIABLE_CHANGE_WHERE에 박힌
          // ackedAt: null을 덮어써야 해서 뒤에 둔다.
          ...(undo ? { ackedAt: { not: null } } : { ackedAt: null }),
        },
        data,
      });
      break;
    }
    case 'inquiry':
      await prisma.inquiry.updateMany({
        where: {
          id: refId,
          deletedAt: null,
          ...(undo ? { ackedAt: { not: null } } : { ackedAt: null }),
        },
        data,
      });
      break;
  }
}

// CONFIRMED_SELF_CANCEL_WHERE를 여기서 다시 export 하지 않는다 — 'use server'
// 파일은 async 함수만 내보낼 수 있다. 조건 상수는 queries에서 직접 가져간다.
