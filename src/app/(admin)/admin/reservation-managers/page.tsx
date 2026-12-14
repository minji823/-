import { AdminReservationManagersView } from '@/components/AdminReservationManagersView';
import { requireAdmin } from '@/lib/auth';
import { getAdminReservationManagers } from '@/lib/queries/reservation-managers';

export default async function AdminReservationManagersPage() {
  await requireAdmin();
  const managers = await getAdminReservationManagers();
  return <AdminReservationManagersView managers={managers} />;
}
