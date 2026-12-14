import type { Banner as DbBanner } from '@prisma/client';
import { unstable_cache } from 'next/cache';

import type { Banner } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

function toDomain(b: DbBanner): Banner {
  return {
    id: b.id,
    title: b.title,
    imageUrl: b.imageUrl,
    linkUrl: b.linkUrl,
    sortOrder: b.sortOrder,
    isActive: b.isActive,
  };
}

// Public home page carousel — only active banners, in display order.
async function queryActiveBanners(): Promise<Banner[]> {
  const rows = await prisma.banner.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(toDomain);
}

// Public active banners via Next Data Cache: DB is queried once instead of per
// request. Banner mutations purge on-demand via updateTag('banners'); the 60s
// revalidate is a safety-net TTL.
export const getActiveBanners = unstable_cache(queryActiveBanners, ['active-banners'], {
  revalidate: 60,
  tags: ['banners'],
});

// Admin management page — includes inactive banners.
export async function getAllBanners(): Promise<Banner[]> {
  const rows = await prisma.banner.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(toDomain);
}
