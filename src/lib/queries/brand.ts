import type { Brand, Campaign } from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { prisma } from '@/lib/prisma';

import { toDomainCampaign } from './campaigns';
import { getFilledSpotCounts } from './spots';

export interface BrandDashboardRow extends Campaign {
  applicantCount: number;
  // 정원을 차지한 신청 수(선정~완료). 모집현황 게이지의 분자.
  selectedCount: number;
}

export interface BrandDashboardData {
  brand: Brand | null;
  campaigns: BrandDashboardRow[];
}

export async function getBrandDashboardData(
  brandId: string,
  locale: Locale,
): Promise<BrandDashboardData> {
  const [brand, campaigns] = await Promise.all([
    prisma.brand.findUnique({ where: { id: brandId } }),
    prisma.campaign.findMany({
      where: { brandId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { applications: true } } },
    }),
  ]);

  const filled = await getFilledSpotCounts(campaigns.map((c) => c.id));

  return {
    brand: brand
      ? {
          id: brand.id,
          businessName: brand.businessName,
          businessRegistrationNo: brand.businessRegistrationNo ?? undefined,
          logoUrl: brand.logoUrl ?? undefined,
          verified: brand.verified,
        }
      : null,
    campaigns: campaigns.map((c) => ({
      ...toDomainCampaign(c, locale),
      applicantCount: c._count.applications,
      selectedCount: filled.get(c.id) ?? 0,
    })),
  };
}
