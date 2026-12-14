import { AdminDashboardView } from '@/components/AdminDashboardView';
import { requireAdmin } from '@/lib/auth';
import { getAdminDashboardData } from '@/lib/queries/admin';

export default async function AdminDashboardPage() {
  await requireAdmin();
  const data = await getAdminDashboardData();
  return <AdminDashboardView data={data} />;
}
