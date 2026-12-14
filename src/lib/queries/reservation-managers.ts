import type { ReservationManagerOption } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

// 예약 담당자 목록(어드민 전용 — 호출부가 requireAdmin을 먼저 부른다).

export interface AdminReservationManager extends ReservationManagerOption {
  sortOrder: number;
  // 이 담당자를 지정한 캠페인 수(삭제되지 않은 것). 0이고 보낸 기록도 없으면 지울 수 있다.
  campaignCount: number;
  messageCount: number;
}

const ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

export async function getAdminReservationManagers(): Promise<AdminReservationManager[]> {
  const rows = await prisma.reservationManager.findMany({
    orderBy: ORDER,
    select: {
      id: true,
      name: true,
      area: true,
      active: true,
      sortOrder: true,
      _count: { select: { campaigns: { where: { deletedAt: null } }, messages: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    area: r.area ?? undefined,
    active: r.active,
    sortOrder: r.sortOrder,
    campaignCount: r._count.campaigns,
    messageCount: r._count.messages,
  }));
}

// 캠페인 폼 셀렉트 후보. 사용 안 함인 담당자도 내려 주고 폼이 거른다 — 이미 그 사람이
// 지정된 캠페인을 수정할 때 현재 값이 셀렉트에서 사라지면 안 된다.
export async function getReservationManagerOptions(): Promise<ReservationManagerOption[]> {
  const rows = await prisma.reservationManager.findMany({
    orderBy: ORDER,
    select: { id: true, name: true, area: true, active: true },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, area: r.area ?? undefined, active: r.active }));
}
