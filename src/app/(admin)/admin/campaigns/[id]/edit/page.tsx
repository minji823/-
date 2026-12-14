import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { CampaignForm } from '@/components/CampaignForm';
import { Button } from '@/components/ui/button';
import { requireAdmin } from '@/lib/auth';
import { getAdminCampaign } from '@/lib/queries/admin';
import { getReservationManagerOptions } from '@/lib/queries/reservation-managers';

// per-type 캠페인 목록이 dashboard로 통합되어 '돌아가기'는 항상 대시보드로 향한다.
const BACK_HREF = '/admin/campaigns';

export default async function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const [campaign, reservationManagers] = await Promise.all([
    getAdminCampaign(id),
    getReservationManagerOptions(),
  ]);
  if (!campaign) notFound();

  return (
    <div className="container mx-auto max-w-4xl px-4 py-8">
      <Button asChild variant="ghost" size="sm" className="mb-4">
        <Link href={BACK_HREF}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          대시보드로 돌아가기
        </Link>
      </Button>

      <div className="mb-6">
        <h2 className="mb-2">캠페인 수정</h2>
        <p className="text-muted-foreground text-sm">{campaign.titleKo}</p>
      </div>

      <CampaignForm
        initial={campaign}
        cancelHref={BACK_HREF}
        successHref={BACK_HREF}
        reservationManagers={reservationManagers}
      />
    </div>
  );
}
