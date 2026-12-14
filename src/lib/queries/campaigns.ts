import { Prisma, type Campaign as DbCampaign } from '@prisma/client';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';

import { blockNoteToPlainText } from '@/lib/blocknote-text';
import {
  parseCampaignExtraSchedules,
  parseCampaignExtraSections,
  parseExtraApplicationFields,
  toCampaignExtraScheduleView,
  visitWindowFromColumns,
  type Campaign,
  type CampaignType,
  type City,
  type Theme,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';
import { prisma } from '@/lib/prisma';

// Mapper-input shape: a Campaign row optionally enriched with the
// Application _count include. All public-facing queries should pass the
// include so applicantCount can populate; admin/brand list queries already
// do the same.
export type DbCampaignWithCount = DbCampaign & {
  _count?: { applications: number };
};

// Exported so the apply action can render applicationEndAt the same way before
// handing it to isCampaignClosed — the closure check must compare the exact
// string the cards show, not a re-derived one.
export function toDateString(d: Date): string {
  // YYYY-MM-DD in UTC. Campaigns store deadlines as DATE (no time component)
  // so timezone shifts shouldn't affect this.
  return d.toISOString().slice(0, 10);
}

// Resolves each per-locale column set to the active locale (vi→en→ko fallback).
// Public/display use only — admin edit needs the raw per-locale columns
// (see toAdminCampaignEdit).
export function toDomainCampaign(c: DbCampaignWithCount, locale: Locale): Campaign {
  return {
    id: c.id,
    createdAt: c.createdAt.toISOString(),
    campaignType: c.campaignType,
    city: c.city,
    theme: c.theme,
    paidArticleKind: c.paidArticleKind ?? undefined,
    title: pickLocale(locale, { ko: c.titleKo, en: c.titleEn, vi: c.titleVi }),
    intro: pickLocale(locale, { ko: c.introKo, en: c.introEn, vi: c.introVi }),
    businessName: pickLocale(locale, {
      ko: c.businessNameKo,
      en: c.businessNameEn,
      vi: c.businessNameVi,
    }),
    isAlwaysOpen: c.isAlwaysOpen,
    applicationStartAt: c.applicationStartAt ? toDateString(c.applicationStartAt) : undefined,
    applicationEndAt: c.applicationEndAt ? toDateString(c.applicationEndAt) : undefined,
    announceAt: c.announceAt ? toDateString(c.announceAt) : undefined,
    contentStartAt: c.contentStartAt ? toDateString(c.contentStartAt) : undefined,
    contentEndAt: c.contentEndAt ? toDateString(c.contentEndAt) : undefined,
    visitWindow: visitWindowFromColumns(c),
    thumbnailUrl: c.thumbnailUrl ?? undefined,
    detailImageUrls: c.detailImageUrls,
    requiredKeywords: c.requiredKeywords,
    requiredHashtags: c.requiredHashtags,
    paidArticleFee: c.paidArticleFee ?? undefined,
    contentGuideSummary:
      pickLocale(locale, {
        ko: c.contentGuideSummaryKo,
        en: c.contentGuideSummaryEn,
        vi: c.contentGuideSummaryVi,
      }) ?? undefined,
    totalSpots: c.totalSpots,
    spotsAvailable: c.spotsAvailable,
    applicantCount: c._count?.applications ?? 0,
    // 기준인원·자사몰 링크 — 신청 폼의 인원 셀렉트 범위와 「추가인원 예약하러가기」가 이
    // 값을 본다. 기자단은 undefined다(인원을 받지 않는다).
    baseHeadcount: c.baseHeadcount ?? undefined,
    storeUrl: c.storeUrl ?? undefined,
    collectsApplicantTime: c.collectsApplicantTime,
    requiredSocials: c.requiredSocials,
    requirementsBody:
      pickLocale(locale, {
        ko: c.requirementsBodyKo,
        en: c.requirementsBodyEn,
        vi: c.requirementsBodyVi,
      }) ?? undefined,
    benefitsBody:
      pickLocale(locale, {
        ko: c.benefitsBodyKo,
        en: c.benefitsBodyEn,
        vi: c.benefitsBodyVi,
      }) ?? undefined,
    // 카드용 평문 요약. 서버에서 한 번 접어 내린다 — 카드마다 클라이언트에서
    // 리치텍스트를 훑을 이유가 없고, 선정 알림톡이 쓰는 것과 같은 변환이다.
    benefitsSummary: blockNoteToPlainText(
      pickLocale(locale, {
        ko: c.benefitsBodyKo,
        en: c.benefitsBodyEn,
        vi: c.benefitsBodyVi,
      }),
    ),
    contentGuideBody:
      pickLocale(locale, {
        ko: c.contentGuideBodyKo,
        en: c.contentGuideBodyEn,
        vi: c.contentGuideBodyVi,
      }) ?? undefined,
    linksBody:
      pickLocale(locale, { ko: c.linksBodyKo, en: c.linksBodyEn, vi: c.linksBodyVi }) ?? undefined,
    noticeBody:
      pickLocale(locale, {
        ko: c.noticeBodyKo,
        en: c.noticeBodyEn,
        vi: c.noticeBodyVi,
      }) ?? undefined,
    visitReservationBody:
      pickLocale(locale, {
        ko: c.visitReservationBodyKo,
        en: c.visitReservationBodyEn,
        vi: c.visitReservationBodyVi,
      }) ?? undefined,
    showMap: c.showMap,
    mapQuery: c.mapQuery ?? undefined,
    // 추가 필드 — 파싱(구조 검사)과 로케일 해석을 이 관문에서 한 번에 끝낸다.
    // 이 아래로는 label/value가 이미 string이라 화면이 pickLocale을 알 필요가 없다.
    extraSchedules: parseCampaignExtraSchedules(c.extraSchedules).map((s) =>
      toCampaignExtraScheduleView(s, pickLocale(locale, s.label)),
    ),
    extraSections: parseCampaignExtraSections(c.extraSections).map((s) => ({
      label: pickLocale(locale, s.label),
      value: pickLocale(locale, s.value),
    })),
    // 신청 폼 커스텀 정의는 **로케일 해석 전** 형태로 내린다 — 표시 필드와 다른 점이다.
    // 신청 폼이 라벨·설명·선택지를 각각 pickLocale해야 하고, 답변 저장 시 선택지 문구를
    // {ko,en,vi} 스냅샷으로 남겨야 하므로 해석된 문자열만으로는 부족하다.
    extraApplicationFields: parseExtraApplicationFields(c.extraApplicationFields),
    extraConfirmationFields: parseExtraApplicationFields(c.extraConfirmationFields),
    status: c.status,
    isVisible: c.isVisible,
    brandId: c.brandId ?? undefined,
  };
}

// Public-facing listing: campaigns visible to anonymous and influencer users.
// Excludes pending_review / rejected (brand/admin-only) and anything the owner
// hasn't published (isVisible=false).
// Pass campaignType to restrict to /campaigns/{type} pages, or city for
// /cities/{city} pages. Omit both for the all-types main listing.
async function queryPublicCampaigns(
  locale: Locale,
  opts: { campaignType?: CampaignType; city?: City } = {},
): Promise<Campaign[]> {
  const { campaignType, city } = opts;
  const rows = await prisma.campaign.findMany({
    where: {
      deletedAt: null,
      isVisible: true,
      status: { in: ['active', 'closed'] },
      ...(campaignType ? { campaignType } : {}),
      ...(city ? { city } : {}),
    },
    // 생성 최신순 — 목록 화면의 **기본 정렬과 같은 순서여야 한다**. 화면은 이 배열을
    // 받아 클라이언트에서 다시 세우므로(CampaignBrowser의 정렬 드롭다운), 서버가 다른
    // 순서로 보내면 하이드레이션 직후 카드가 눈에 띄게 재배치된다.
    // @@index([deletedAt, createdAt(sort: Desc)])가 이 정렬을 받친다.
    orderBy: [{ createdAt: 'desc' }],
    include: { _count: { select: { applications: true } } },
  });
  return rows.map((r) => toDomainCampaign(r, locale));
}

// Public campaign lists via Next Data Cache: DB is queried at most once per
// (locale, filters) instead of per request. Campaign mutations purge on-demand
// via updateTag('campaigns'); the 60s revalidate is a safety-net TTL (also
// catches spotsAvailable changes from user applications, which aren't tagged).
export const getPublicCampaigns = unstable_cache(queryPublicCampaigns, ['public-campaigns'], {
  revalidate: 60,
  tags: ['campaigns'],
});

// Accent-folded, lowercased haystack across all 9 searchable locale columns
// (title / business name / intro × ko/en/vi). MUST stay identical to the
// expression indexed by campaigns_search_trgm_idx (migration
// 20260729000000_campaign_search_trgm) so the GIN trigram index backs it.
const SEARCH_HAYSTACK = Prisma.raw(`public.f_unaccent(lower(
  coalesce(title_ko,'')||' '||coalesce(title_en,'')||' '||coalesce(title_vi,'')||' '||
  coalesce(business_name_ko,'')||' '||coalesce(business_name_en,'')||' '||coalesce(business_name_vi,'')||' '||
  coalesce(intro_ko,'')||' '||coalesce(intro_en,'')||' '||coalesce(intro_vi,'')
))`);

// Candidate campaign ids for a search needle, ranked by relevance. Matches are
// fuzzy (pg_trgm word-similarity `<%`, typo-tolerant) OR substring (LIKE, for
// exact partial matches the fuzzy threshold misses), both accent-insensitive,
// OR a structured theme-category match (themes resolved upstream from the query
// via detectThemes — so "맛집" finds all food campaigns, not just ones with the
// word in their text). Same visibility gating as the public lists. Order: a
// theme match or text relevance, then the public list's own tiebreak (생성 최신순).
// 마감 건을 뒤로 미는 `status ASC` 타이브레이크는 뺐다 — 목록이 모집 중/마감 두 섹션을
// 쓰던 시절의 규칙이고, 지금은 한 그리드에 섞어 흑백 썸네일로 구분한다.
function rankedCampaignIds(needle: string, themes: Theme[], limit: number) {
  const themeMatch =
    themes.length > 0 ? Prisma.sql`theme::text IN (${Prisma.join(themes)})` : Prisma.sql`false`;
  return prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id
    FROM campaigns
    WHERE deleted_at IS NULL AND is_visible = true AND status IN ('active','closed')
      AND ( public.f_unaccent(${needle}) <% ${SEARCH_HAYSTACK}
            OR ${SEARCH_HAYSTACK} LIKE '%' || public.f_unaccent(${needle}) || '%'
            OR ${themeMatch} )
    ORDER BY GREATEST(
               word_similarity(public.f_unaccent(${needle}), ${SEARCH_HAYSTACK}),
               CASE WHEN ${themeMatch} THEN 1 ELSE 0 END
             ) DESC,
             created_at DESC
    LIMIT ${limit}
  `);
}

const SEARCH_LIMIT = 60;

// Free-text campaign search across all locales. Returns the same Campaign
// domain shape as the public lists, ranked by relevance. Not cached: the
// trigram index makes it cheap, and search queries are unbounded so an
// unstable_cache would accumulate one entry per distinct query.
export async function searchPublicCampaigns(
  locale: Locale,
  rawQuery: string,
  themes: Theme[] = [],
): Promise<Campaign[]> {
  const needle = rawQuery.trim().toLowerCase();
  if (!needle) return [];

  const ranked = await rankedCampaignIds(needle, themes, SEARCH_LIMIT);
  if (ranked.length === 0) return [];

  const ids = ranked.map((r) => r.id);
  // findMany doesn't preserve IN() ordering, so hydrate then re-sort to the
  // ranked order.
  const rows = await prisma.campaign.findMany({
    where: { id: { in: ids } },
    include: { _count: { select: { applications: true } } },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toDomainCampaign(row, locale)] : [];
  });
}

export interface CampaignSuggestion {
  id: string;
  title: string;
  businessName: string;
}

// Lightweight autocomplete: top few matches for a partial query. Uncached —
// it's called per keystroke through a server action, so caching would just
// bloat the data cache with one entry per prefix.
export async function suggestCampaigns(
  locale: Locale,
  rawQuery: string,
  themes: Theme[] = [],
  limit = 6,
): Promise<CampaignSuggestion[]> {
  const needle = rawQuery.trim().toLowerCase();
  if (!needle) return [];

  const ranked = await rankedCampaignIds(needle, themes, limit);
  if (ranked.length === 0) return [];

  const ids = ranked.map((r) => r.id);
  const rows = await prisma.campaign.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      titleKo: true,
      titleEn: true,
      titleVi: true,
      businessNameKo: true,
      businessNameEn: true,
      businessNameVi: true,
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [
      {
        id: r.id,
        title: pickLocale(locale, { ko: r.titleKo, en: r.titleEn, vi: r.titleVi }),
        businessName: pickLocale(locale, {
          ko: r.businessNameKo,
          en: r.businessNameEn,
          vi: r.businessNameVi,
        }),
      },
    ];
  });
}

export interface CampaignDetail {
  campaign: Campaign;
  // null for internal (admin-created) campaigns; otherwise the brand's
  // display name so the detail page can credit the sponsor.
  brandName: string | null;
  applicantCount: number;
}

// Ids + last-modified stamps of every publicly reachable campaign, for
// sitemap.xml. Deliberately not the full domain object: the sitemap only needs
// <loc> and <lastmod>, and it is locale-independent. The WHERE clause must stay
// in step with queryPublicCampaigns above — a campaign listed here but hidden
// by getCampaignDetail would be a soft 404 in the crawler's eyes.
export async function getCampaignSitemapEntries(): Promise<{ id: string; updatedAt: Date }[]> {
  return prisma.campaign.findMany({
    where: { deletedAt: null, isVisible: true, status: { in: ['active', 'closed'] } },
    select: { id: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  });
}

// Detail view for a single public campaign. Returns null for missing IDs,
// for non-public statuses (pending_review / rejected), and for unpublished
// campaigns (isVisible=false) so we don't leak in-flight or hidden campaigns
// through deep links.
async function queryCampaignDetail(id: string, locale: Locale): Promise<CampaignDetail | null> {
  const row = await prisma.campaign.findFirst({
    where: { id, deletedAt: null },
    include: {
      brand: { select: { businessName: true } },
      _count: { select: { applications: true } },
    },
  });
  if (!row) return null;
  if (!row.isVisible) return null;
  if (row.status !== 'active' && row.status !== 'closed') return null;

  return {
    campaign: toDomainCampaign(row, locale),
    brandName: row.brand?.businessName ?? null,
    applicantCount: row._count.applications,
  };
}

// Per-request memoisation (NOT the Data Cache — this is never shared across
// requests, so an unpublished campaign can't leak from one visitor to another).
// generateMetadata and the page body both ask for the same detail row; cache()
// collapses that into one query whenever the locale matches, which is every
// ko visitor — i.e. nearly all search traffic.
export const getCampaignDetail = cache(queryCampaignDetail);
