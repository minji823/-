import { NoticeForm } from '@/components/NoticeForm';
import { requireAdmin } from '@/lib/auth';

export default async function AdminNoticeNewPage() {
  await requireAdmin();
  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <h2 className="mb-6">공지 등록</h2>
      <NoticeForm />
    </div>
  );
}
