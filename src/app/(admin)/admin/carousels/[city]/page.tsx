import { notFound } from 'next/navigation';

import { AdminHomeCarouselsView } from '@/components/AdminHomeCarouselsView';
import { requireAdmin } from '@/lib/auth';
import { CITIES, type City } from '@/lib/domain';
import { getAllHomeCarousels } from '@/lib/queries/home-carousels';

function isCity(value: string): value is City {
  return (CITIES as readonly string[]).includes(value);
}

// 도시 목록 페이지(/cities/[city]) 상단에 걸리는 캐러셀 관리. 메인
// (/admin/carousels)과 **같은 화면**을 쓰고 범위만 다르다.
export default async function AdminCityCarouselsPage({
  params,
}: {
  params: Promise<{ city: string }>;
}) {
  await requireAdmin();
  const { city } = await params;
  if (!isCity(city)) notFound();

  const carousels = await getAllHomeCarousels(city);
  return <AdminHomeCarouselsView carousels={carousels} city={city} />;
}
