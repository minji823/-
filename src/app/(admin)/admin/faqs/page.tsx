import { AdminFaqsView } from '@/components/AdminFaqsView';
import { requireAdmin } from '@/lib/auth';
import { getAdminFaqCategories, getAdminFaqs } from '@/lib/queries/faqs';
import { getAdminFaqGuideEnabled } from '@/lib/queries/site-settings';

export default async function AdminFaqsPage() {
  await requireAdmin();
  const [faqs, categories, faqGuideEnabled] = await Promise.all([
    getAdminFaqs(),
    getAdminFaqCategories(),
    getAdminFaqGuideEnabled(),
  ]);
  return <AdminFaqsView faqs={faqs} categories={categories} faqGuideEnabled={faqGuideEnabled} />;
}
