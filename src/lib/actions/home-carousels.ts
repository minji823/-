'use server';

import { revalidatePath, updateTag } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { requireAdmin } from '@/lib/auth';
import { CITIES, type Campaign, type City } from '@/lib/domain';
import type { LocalizedText } from '@/lib/i18n/config';
import { optionalText, requiredText } from '@/lib/i18n/localized-columns';
import { prisma } from '@/lib/prisma';
import { searchCampaignsForCarousel } from '@/lib/queries/home-carousels';

export type CarouselResult = { ok: true } | { ok: false; error: string };

const MAX_TITLE = 60;

// Placeholder title for newly created carousels. Admin renames it inline.
const DEFAULT_TITLE = '새 캐러셀';

// 캐러셀은 메인과 도시 목록 페이지 양쪽에 걸린다. 어느 범위가 바뀌었는지 알 수 있는
// 경로(create·delete)에서도 **전 범위를 갈아 준다** — 캐러셀을 다른 도시로 옮기는
// 기능은 없지만, 범위별로 갈라 무효화하면 한쪽을 빼먹었을 때 화면이 낡은 채로 남고
// 그걸 알아채기 어렵다. 캐러셀 변경은 드물어 비용도 무의미하다.
async function revalidate() {
  updateTag('carousels'); // Data Cache: getActiveHomeCarousels (로케일 × 범위별)
  revalidatePath('/');
  // /admin 서브트리 전체 — 도시별 /admin/carousels/[city]까지 한 번에 덮는다.
  await revalidateAdminArea();
  for (const city of CITIES) {
    revalidatePath(`/cities/${city}`);
  }
}

// --- Carousel CRUD -------------------------------------------------------

// city를 생략하면 메인(홈) 캐러셀이다. 정렬 번호도 **그 범위 안에서만** 센다 —
// 범위를 섞어 세면 도시 캐러셀 하나를 만들었을 때 메인 목록 끝번호가 튄다.
export async function createHomeCarouselAction(
  city?: City,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  await requireAdmin();

  // Append to the end of the list with a placeholder title. New carousels start
  // hidden (isActive=false) so the admin can curate campaigns and rename the
  // title inline before exposing them on the home page.
  const last = await prisma.homeCarousel.findFirst({
    where: { city: city ?? null },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  });
  const created = await prisma.homeCarousel.create({
    // Inline rename edits the ko title; en/vi fall back to ko until edited.
    data: {
      titleKo: DEFAULT_TITLE,
      city: city ?? null,
      sortOrder: (last?.sortOrder ?? -1) + 1,
      isActive: false,
    },
  });

  await revalidate();
  return { ok: true, id: created.id };
}

export async function updateHomeCarouselTitleAction(
  id: string,
  title: LocalizedText,
): Promise<CarouselResult> {
  await requireAdmin();
  if (!title.ko.trim()) return { ok: false, error: '제목(한국어)을 비울 수 없습니다.' };
  if ([title.ko, title.en, title.vi].some((v) => (v ?? '').length > MAX_TITLE)) {
    return { ok: false, error: `제목은 ${MAX_TITLE}자 이하여야 합니다.` };
  }

  await prisma.homeCarousel.update({
    where: { id },
    data: {
      titleKo: requiredText(title.ko),
      titleEn: optionalText(title.en),
      titleVi: optionalText(title.vi),
    },
  });
  await revalidate();
  return { ok: true };
}

export async function setHomeCarouselActiveAction(
  id: string,
  isActive: boolean,
): Promise<CarouselResult> {
  await requireAdmin();
  await prisma.homeCarousel.update({ where: { id }, data: { isActive } });
  await revalidate();
  return { ok: true };
}

export async function deleteHomeCarouselAction(id: string): Promise<CarouselResult> {
  await requireAdmin();
  // Items cascade via the FK.
  await prisma.homeCarousel.delete({ where: { id } });
  await revalidate();
  return { ok: true };
}

// Persist a new top-level ordering. `orderedIds` is the full list of carousel
// ids in their intended display order.
export async function reorderHomeCarouselsAction(orderedIds: string[]): Promise<CarouselResult> {
  await requireAdmin();
  await prisma.$transaction(
    orderedIds.map((id, index) =>
      prisma.homeCarousel.update({ where: { id }, data: { sortOrder: index } }),
    ),
  );
  await revalidate();
  return { ok: true };
}

// --- Campaign membership -------------------------------------------------

export async function addCampaignToCarouselAction(
  carouselId: string,
  campaignId: string,
): Promise<CarouselResult> {
  await requireAdmin();

  const exists = await prisma.homeCarouselItem.findUnique({
    where: { carouselId_campaignId: { carouselId, campaignId } },
    select: { id: true },
  });
  if (exists) return { ok: false, error: '이미 추가된 캠페인입니다.' };

  // Append to the end of this carousel.
  const last = await prisma.homeCarouselItem.findFirst({
    where: { carouselId },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  });
  await prisma.homeCarouselItem.create({
    data: { carouselId, campaignId, sortOrder: (last?.sortOrder ?? -1) + 1 },
  });

  await revalidate();
  return { ok: true };
}

export async function removeCampaignFromCarouselAction(
  carouselId: string,
  campaignId: string,
): Promise<CarouselResult> {
  await requireAdmin();
  await prisma.homeCarouselItem.deleteMany({ where: { carouselId, campaignId } });
  await revalidate();
  return { ok: true };
}

// Persist campaign order within one carousel. `orderedCampaignIds` is the full
// list of pinned campaign ids in their intended order.
export async function reorderCarouselCampaignsAction(
  carouselId: string,
  orderedCampaignIds: string[],
): Promise<CarouselResult> {
  await requireAdmin();
  await prisma.$transaction(
    orderedCampaignIds.map((campaignId, index) =>
      prisma.homeCarouselItem.updateMany({
        where: { carouselId, campaignId },
        data: { sortOrder: index },
      }),
    ),
  );
  await revalidate();
  return { ok: true };
}

// --- Search (for the add-campaign combobox) ------------------------------

export async function searchCampaignsForCarouselAction(
  query: string,
  excludeIds: string[],
  city?: City,
): Promise<Campaign[]> {
  await requireAdmin();
  return searchCampaignsForCarousel(query, excludeIds, city);
}
