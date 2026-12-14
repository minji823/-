import { AdminBrandsView } from '@/components/AdminBrandsView';
import { requireAdmin } from '@/lib/auth';
import { getAdminBrands } from '@/lib/queries/admin';

export default async function AdminBrandsPage() {
  await requireAdmin();
  const brands = await getAdminBrands();
  return <AdminBrandsView brands={brands} />;
}
