import { notFound } from 'next/navigation';

import { AdminMemberDetailView } from '@/components/AdminMemberDetailView';
import { requireAdmin } from '@/lib/auth';
import { getAdminMemberDetail } from '@/lib/queries/admin';

export default async function AdminMemberDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const member = await getAdminMemberDetail(id);
  if (!member) notFound();

  return <AdminMemberDetailView member={member} />;
}
