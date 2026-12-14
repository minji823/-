import { notFound } from 'next/navigation';

import { NoticeForm } from '@/components/NoticeForm';
import { requireAdmin } from '@/lib/auth';
import { getAdminNotice } from '@/lib/queries/notices';

export default async function AdminNoticeEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const notice = await getAdminNotice(id);
  if (!notice) notFound();
  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <h2 className="mb-6">공지 수정</h2>
      <NoticeForm initial={notice} />
    </div>
  );
}
