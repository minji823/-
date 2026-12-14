'use server';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { requireAdmin } from '@/lib/auth';
import { isLarkAppConfigured, listLarkChatMembers, type LarkChatMember } from '@/lib/lark-app';
import { prisma } from '@/lib/prisma';

// 어드민 「예약 담당자」 메뉴 — 예약 카드가 멘션할 운영팀 사람을 관리한다(관리자 전용).
//
// 담당자는 운영팀 멤버 목록에서 고른다(데모에서는 가상의 운영팀). 등록할 때 서버가 멤버
// 목록을 다시 읽어 그 id가 실제 멤버인지 확인한다 — 클라이언트가 보낸 값을 그대로 믿지
// 않는다.

export type ReservationManagerActionResult = { ok: true } | { ok: false; error: string };

const NAME_MAX = 30;
const AREA_MAX = 50;

async function groupMembers(): Promise<LarkChatMember[] | { error: string }> {
  if (!isLarkAppConfigured()) return { error: '운영팀 멤버 목록을 불러올 수 없습니다.' };
  try {
    return await listLarkChatMembers('demo');
  } catch (err) {
    console.error('[reservation-managers] 그룹 멤버 조회 실패', {
      error: err instanceof Error ? err.message : String(err),
    });
    return { error: '운영팀 멤버를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.' };
  }
}

// [담당자 추가] 창의 후보 — 그룹 멤버 중 아직 등록하지 않은 사람.
export async function listReservationManagerCandidatesAction(): Promise<
  { ok: true; members: LarkChatMember[] } | { ok: false; error: string }
> {
  await requireAdmin();
  const members = await groupMembers();
  if ('error' in members) return { ok: false, error: members.error };
  const registered = new Set(
    (await prisma.reservationManager.findMany({ select: { larkOpenId: true } })).map(
      (m) => m.larkOpenId,
    ),
  );
  return {
    ok: true,
    members: members
      .filter((m) => !registered.has(m.openId))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko')),
  };
}

function validateFields(input: { name: string; area?: string }): string | null {
  const name = input.name.trim();
  if (!name) return '이름을 입력해주세요.';
  if (name.length > NAME_MAX) return `이름은 ${NAME_MAX}자 이내로 입력해주세요.`;
  if ((input.area?.trim().length ?? 0) > AREA_MAX) {
    return `담당 영역은 ${AREA_MAX}자 이내로 입력해주세요.`;
  }
  return null;
}

export async function createReservationManagerAction(input: {
  openId: string;
  name: string;
  area?: string;
}): Promise<ReservationManagerActionResult> {
  await requireAdmin();
  const error = validateFields(input);
  if (error) return { ok: false, error };

  const members = await groupMembers();
  if ('error' in members) return { ok: false, error: members.error };
  if (!members.some((m) => m.openId === input.openId)) {
    return { ok: false, error: '운영팀 멤버가 아닙니다. 목록에서 다시 골라 주세요.' };
  }
  if (await prisma.reservationManager.findUnique({ where: { larkOpenId: input.openId } })) {
    return { ok: false, error: '이미 등록된 담당자입니다.' };
  }

  const last = await prisma.reservationManager.aggregate({ _max: { sortOrder: true } });
  await prisma.reservationManager.create({
    data: {
      larkOpenId: input.openId,
      name: input.name.trim(),
      area: input.area?.trim() || null,
      sortOrder: (last._max.sortOrder ?? 0) + 1,
    },
  });
  await revalidateAdminArea();
  return { ok: true };
}

export async function updateReservationManagerAction(input: {
  id: string;
  name: string;
  area?: string;
  active: boolean;
  sortOrder: number;
}): Promise<ReservationManagerActionResult> {
  await requireAdmin();
  const error = validateFields(input);
  if (error) return { ok: false, error };
  if (!Number.isInteger(input.sortOrder) || input.sortOrder < 0 || input.sortOrder > 999) {
    return { ok: false, error: '순서는 0~999 사이 숫자로 입력해주세요.' };
  }

  const updated = await prisma.reservationManager.updateMany({
    where: { id: input.id },
    data: {
      name: input.name.trim(),
      area: input.area?.trim() || null,
      active: input.active,
      sortOrder: input.sortOrder,
    },
  });
  if (updated.count === 0) return { ok: false, error: '담당자를 찾을 수 없습니다.' };
  await revalidateAdminArea();
  return { ok: true };
}

// 지정된 캠페인도 보낸 기록도 없는 담당자만 지운다(잘못 등록한 경우). 쓰인 적이 있으면
// 「사용 안 함」으로 거둔다 — 지우면 기록의 담당자 연결이 끊긴다.
export async function deleteReservationManagerAction(
  id: string,
): Promise<ReservationManagerActionResult> {
  await requireAdmin();
  const manager = await prisma.reservationManager.findUnique({
    where: { id },
    select: { _count: { select: { campaigns: true, messages: true } } },
  });
  if (!manager) return { ok: false, error: '담당자를 찾을 수 없습니다.' };
  if (manager._count.campaigns > 0 || manager._count.messages > 0) {
    return {
      ok: false,
      error:
        '캠페인에 지정됐거나 예약 메시지를 받은 담당자는 지울 수 없습니다. 「사용 안 함」으로 바꿔 주세요.',
    };
  }
  await prisma.reservationManager.delete({ where: { id } });
  await revalidateAdminArea();
  return { ok: true };
}
