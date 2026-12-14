import { AdminBannersView } from '@/components/AdminBannersView';
import { requireAdmin } from '@/lib/auth';
import { getAllBanners } from '@/lib/queries/banners';

export default async function AdminBannersPage() {
  await requireAdmin();
  const banners = await getAllBanners();
  return <AdminBannersView banners={banners} />;
}
