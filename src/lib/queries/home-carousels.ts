import { unstable_cache } from 'next/cache';

import type { Campaign, City, HomeCarousel } from '@/lib/domain';
import { DEFAULT_LOCALE, type Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';
import { prisma } from '@/lib/prisma';

import { toDomainCampaign } from './campaigns';

// 공개 화면: 이 범위의 활성 캐러셀을 순서대로, 각자 핀한 캠페인과 함께.
// **city가 undefined면 메인(홈)** — DB에서는 NULL이다. 값이 있으면 그 도시의 목록
// 페이지 상단에 걸리는 캐러셀만 나온다.
//
// 공개 목록과 같은 가시성 규칙을 쓴다(active/closed + isVisible) — **숨김
// (isVisible=false) 캠페인만 핀돼 있어도 조용히 빠진다.** 마감된 캠페인은 빼지 않는다:
// 목록에서 흑백 썸네일 + 「마감」 뱃지로 계속 보여주기로 했으므로, 캐러셀에서만 통째로
// 사라지면 같은 캠페인이 화면마다 다르게 취급된다. 그래서 남는 캠페인이 없는 캐러셀은
// 통째로 버린다(제목만 덩그러니 나오는 걸 막는다).
async function queryActiveHomeCarousels(locale: Locale, city?: City): Promise<HomeCarousel[]> {
  const rows = await prisma.homeCarousel.findMany({
    where: { isActive: true, city: city ?? null },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      items: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        where: {
          campaign: { status: { in: ['active', 'closed'] }, isVisible: true, deletedAt: null },
        },
        include: {
          campaign: { include: { _count: { select: { applications: true } } } },
        },
      },
    },
  });

  return rows
    .map((c) => ({
      id: c.id,
      title: pickLocale(locale, { ko: c.titleKo, en: c.titleEn, vi: c.titleVi }),
      sortOrder: c.sortOrder,
      isActive: c.isActive,
      campaigns: c.items.map((i) => toDomainCampaign(i.campaign, locale)),
    }))
    .filter((c) => c.campaigns.length > 0);
}

// 공개 캐러셀을 Next Data Cache로: 요청마다가 아니라 **(로케일 × 범위)당 한 번**만
// DB를 읽는다 — unstable_cache는 인자를 키에 포함하므로 메인과 도시별이 서로 섞이지
// 않는다. 어드민 변경은 updateTag('carousels' | 'campaigns')로 즉시 무효화하고,
// 60초 revalidate는 태그가 안 걸린 값(예: spotsAvailable)의 안전망 TTL이다.
export const getActiveHomeCarousels = unstable_cache(
  queryActiveHomeCarousels,
  ['active-home-carousels'],
  { revalidate: 60, tags: ['carousels', 'campaigns'] },
);

// Raw per-locale carousel shape for the admin management page (all three title
// languages, unresolved) so the admin can edit each. Campaigns display in ko.
export interface HomeCarouselAdmin {
  id: string;
  // 이 캐러셀이 걸리는 범위. NULL(undefined)이면 메인. 캠페인 추가 검색을 이 도시로
  // 좁히는 데 쓴다 — 화면이 상위에서 city를 흘려보내지 않아도 캐러셀이 스스로 안다.
  city?: City;
  titleKo: string;
  titleEn: string;
  titleVi: string;
  sortOrder: number;
  isActive: boolean;
  campaigns: Campaign[];
}

// 어드민 관리 화면: 이 범위의 모든 캐러셀(비활성 포함)과 핀한 캠페인 전부(상태 무관) —
// 관리자가 큐레이션한 그대로를 보여준다. city가 undefined면 메인.
export async function getAllHomeCarousels(city?: City): Promise<HomeCarouselAdmin[]> {
  const rows = await prisma.homeCarousel.findMany({
    where: { city: city ?? null },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      items: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        where: { campaign: { deletedAt: null } },
        include: {
          campaign: { include: { _count: { select: { applications: true } } } },
        },
      },
    },
  });

  return rows.map((c) => ({
    id: c.id,
    city: c.city ?? undefined,
    titleKo: c.titleKo,
    titleEn: c.titleEn ?? '',
    titleVi: c.titleVi ?? '',
    sortOrder: c.sortOrder,
    isActive: c.isActive,
    campaigns: c.items.map((i) => toDomainCampaign(i.campaign, DEFAULT_LOCALE)),
  }));
}

// Admin "add campaign" search. Matches active campaigns by title or 업체명,
// optionally excluding ids already pinned to the carousel. Capped small to
// keep the combobox snappy.
// city를 넘기면 **그 도시 캠페인만** 나온다 — 도시 캐러셀에 다른 도시 캠페인을 핀하면
// 그 도시 목록 페이지에 엉뚱한 캠페인이 걸린다. 메인 캐러셀(city 없음)은 전 도시를 본다.
export async function searchCampaignsForCarousel(
  query: string,
  excludeIds: string[] = [],
  city?: City,
  limit = 10,
): Promise<Campaign[]> {
  const q = query.trim();
  const rows = await prisma.campaign.findMany({
    where: {
      deletedAt: null,
      status: 'active',
      ...(city ? { city } : {}),
      ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
      ...(q
        ? {
            OR: [
              { titleKo: { contains: q, mode: 'insensitive' } },
              { businessNameKo: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }],
    take: limit,
    include: { _count: { select: { applications: true } } },
  });
  return rows.map((r) => toDomainCampaign(r, DEFAULT_LOCALE));
}
