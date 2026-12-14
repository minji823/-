import { SPOT_FILLING_STATUSES } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

// 캠페인별 "정원을 차지한" 신청 수(선정~완료 상태)를 한 번에 집계한다.
// 모집현황 게이지의 분자(filled)로 쓰인다. spotsAvailable 컬럼과 달리 항상
// 현재 신청 상태에서 실시간 산출되므로 취소·노쇼 시 자동으로 줄어든다.
export async function getFilledSpotCounts(campaignIds: string[]): Promise<Map<string, number>> {
  if (campaignIds.length === 0) return new Map();
  const groups = await prisma.application.groupBy({
    by: ['campaignId'],
    where: {
      campaignId: { in: campaignIds },
      status: { in: [...SPOT_FILLING_STATUSES] },
    },
    _count: { _all: true },
  });
  return new Map(groups.map((g) => [g.campaignId, g._count._all]));
}

export async function getFilledSpotCount(campaignId: string): Promise<number> {
  const map = await getFilledSpotCounts([campaignId]);
  return map.get(campaignId) ?? 0;
}
