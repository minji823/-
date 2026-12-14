import { AdminMembersView } from '@/components/AdminMembersView';
import { requireAdmin } from '@/lib/auth';
import { getAdminMembers } from '@/lib/queries/admin';

export default async function AdminMembersPage() {
  await requireAdmin();
  const members = await getAdminMembers();
  return <AdminMembersView members={members} />;
}
