import { AdminNoticesView } from '@/components/AdminNoticesView';
import { requireAdmin } from '@/lib/auth';
import { getAdminNotices } from '@/lib/queries/notices';

export default async function AdminNoticesPage() {
  await requireAdmin();
  const notices = await getAdminNotices();
  return <AdminNoticesView notices={notices} />;
}
