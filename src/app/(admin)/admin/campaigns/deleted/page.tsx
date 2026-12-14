import { AdminDeletedCampaignsView } from '@/components/AdminDeletedCampaignsView';
import { requireAdmin } from '@/lib/auth';
import { getDeletedCampaigns } from '@/lib/queries/admin-campaigns';

export default async function DeletedCampaignsPage() {
  await requireAdmin();
  const campaigns = await getDeletedCampaigns();
  return <AdminDeletedCampaignsView campaigns={campaigns} />;
}
