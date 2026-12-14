import { FaqForm } from '@/components/FaqForm';
import { requireAdmin } from '@/lib/auth';
import { getAdminFaqCategories } from '@/lib/queries/faqs';

export default async function AdminFaqNewPage() {
  await requireAdmin();
  const categories = await getAdminFaqCategories();
  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <h2 className="mb-6">FAQ 등록</h2>
      <FaqForm categories={categories} />
    </div>
  );
}
