import { AdminHomeCarouselsView } from '@/components/AdminHomeCarouselsView';
import { requireAdmin } from '@/lib/auth';
import { getAllHomeCarousels } from '@/lib/queries/home-carousels';

export default async function AdminCarouselsPage() {
  await requireAdmin();
  const carousels = await getAllHomeCarousels();
  return <AdminHomeCarouselsView carousels={carousels} />;
}
