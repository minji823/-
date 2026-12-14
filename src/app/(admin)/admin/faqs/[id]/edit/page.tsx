import { notFound } from 'next/navigation';

import { FaqForm } from '@/components/FaqForm';
import { requireAdmin } from '@/lib/auth';
import { getAdminFaq, getAdminFaqCategories } from '@/lib/queries/faqs';

export default async function AdminFaqEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const [faq, categories] = await Promise.all([getAdminFaq(id), getAdminFaqCategories()]);
  if (!faq) notFound();
  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <h2 className="mb-6">FAQ 수정</h2>
      <FaqForm initial={faq} categories={categories} />
    </div>
  );
}
