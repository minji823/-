import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

import { CampaignForm } from '@/components/CampaignForm';
import { Button } from '@/components/ui/button';
import { requireAdmin } from '@/lib/auth';
import { getAdminCampaign } from '@/lib/queries/admin';
import { getReservationManagerOptions } from '@/lib/queries/reservation-managers';

// Optional `?from={id}` prefills the form from an existing campaign (복제).
// The source is only used for initial values — submitting still creates a new
// campaign, born hidden. Missing/invalid ids just fall through to a blank form.
export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  await requireAdmin();
  const { from } = await searchParams;
  const [source, reservationManagers] = await Promise.all([
    from ? getAdminCampaign(from) : null,
    getReservationManagerOptions(),
  ]);
  const isDuplicate = !!source;

  return (
    <div className="container mx-auto max-w-4xl px-4 py-8">
      <Button asChild variant="ghost" size="sm" className="mb-4">
        <Link href="/admin/campaigns">
          <ArrowLeft className="mr-2 h-4 w-4" />
          대시보드로 돌아가기
        </Link>
      </Button>

      <div className="mb-6">
        <h2 className="mb-2">{isDuplicate ? '캠페인 복제' : '새 캠페인 만들기'}</h2>
        <p className="text-muted-foreground text-sm">
          {isDuplicate
            ? '기존 캠페인의 내용을 불러왔습니다. 달라지는 항목만 수정한 뒤 생성하세요. 복제된 캠페인은 비공개 상태로 생성됩니다.'
            : '새로운 캠페인을 등록합니다. 필수 항목을 모두 입력한 뒤 생성하기를 누르세요.'}
        </p>
      </div>

      <CampaignForm
        initial={source ?? undefined}
        mode="create"
        cancelHref="/admin/campaigns"
        successHref="/admin/campaigns"
        reservationManagers={reservationManagers}
      />
    </div>
  );
}
