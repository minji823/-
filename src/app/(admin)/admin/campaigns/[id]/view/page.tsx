import { notFound } from 'next/navigation';

import { CampaignDetailView } from '@/components/CampaignDetailView';
import { requireAdmin } from '@/lib/auth';
import { renderCampaignBodyHtml } from '@/lib/campaign-body-html';
import { kstToday } from '@/lib/kst';
import { getAdminCampaignDetail } from '@/lib/queries/admin';

// Admin-only campaign detail preview. Works for pending_review / rejected / soft-deleted
// campaigns that the public /campaigns/[id] route intentionally hides. No apply
// context is passed, so the application form never renders here.
export default async function AdminCampaignViewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const detail = await getAdminCampaignDetail(id);
  if (!detail) notFound();

  const bodyHtml = await renderCampaignBodyHtml(detail.campaign);

  return (
    <CampaignDetailView
      campaign={detail.campaign}
      bodyHtml={bodyHtml}
      brandName={detail.brandName}
      applicantCount={detail.applicantCount}
      applicant={null}
      today={kstToday()}
      readOnly={detail.deleted}
    />
  );
}
