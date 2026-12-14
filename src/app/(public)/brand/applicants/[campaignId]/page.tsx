import { notFound, redirect } from 'next/navigation';

import { NotReadyNotice } from '@/components/NotReadyNotice';
import { canManageCampaign, requireBrand } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

// Stub during the 1차 개편. Ownership check stays so an unauthorized brand
// can't probe other brands' campaign IDs via the URL.
export default async function BrandApplicantsPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  const profile = await requireBrand();
  const { campaignId } = await params;

  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, deletedAt: null },
    select: { brandId: true },
  });
  if (!campaign) notFound();
  if (!canManageCampaign(profile, campaign)) redirect('/brand');

  return (
    <NotReadyNotice
      title="지원자 관리는 아직 준비 중입니다"
      description="지원자 검토·선정 기능은 곧 제공될 예정입니다. 지원자 명단이 필요하시면 관리자에게 문의해주세요."
    />
  );
}
