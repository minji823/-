import type { Prisma } from '@prisma/client';

import { kstToday, totalPagesFor, utcDay } from '@/lib/admin-list-params';
import {
  visitWindowFromColumns,
  type CampaignStatus,
  type CampaignType,
  type City,
  type PaidArticleKind,
  type Theme,
  type VisitWindow,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';

import { getFilledSpotCounts } from './spots';

// Backing query for /admin/campaigns. Deliberately does NOT go through
// toDomainCampaign: the domain Campaign carries all seven BlockNote rich-text
// bodies, none of which the table renders, and shipping them would put every
// campaign's full article text into the RSC payload. Select only what the row
// draws.
export interface AdminCampaignListRow {
  id: string;
  campaignType: CampaignType;
  // 원고료 종류 — 유형 뱃지가 `원고료, 상단` / `원고료, 일반`으로 갈린다
  // (campaignTypeAdminLabel). paid_article 외에는 항상 null.
  paidArticleKind: PaidArticleKind | null;
  city: City;
  theme: Theme;
  // ko only — the admin surface isn't localized.
  title: string;
  // null = 내부 자체 진행 (no brand).
  brandName: string | null;
  status: CampaignStatus;
  isVisible: boolean;
  isAlwaysOpen: boolean;
  applicationEndAt: string | null;
  // 파생 마감(고를 날짜 없음) 판정용. 공개 화면과 같은 isCampaignClosed를 돌린다.
  visitWindow: VisitWindow;
  totalSpots: number;
  // 전체 신청 수(모든 상태). "지원자" 열.
  applicantCount: number;
  // 정원을 차지한 신청 수(선정~완료). 모집현황 게이지의 분자.
  selectedCount: number;
}

export type CampaignSort = 'default' | 'deadline_asc' | 'deadline_desc';

export interface AdminCampaignFilters {
  // 제목 · 입점사명. 그 외 축(지역·테마 등)은 전용 필터가 있으므로 검색 대상이
  // 아니다 — 검색과 필터가 서로 다른 축을 잡으면 결과가 어긋나 혼란스럽다.
  q?: string;
  campaignType?: CampaignType;
  city?: City;
  theme?: Theme;
  status?: CampaignStatus;
  alwaysOpenOnly?: boolean;
  // 신청 종료일이 지난 건만. **status와 직교하는 축이다** — 종료일 경과는 DB status를
  // 바꾸지 않는 파생 마감이라 status 필터로는 걸리지 않는다. `status=active` +
  // `expiredOnly`가 곧 "DB는 열려 있는데 공개 화면엔 마감으로 보이는" 목록이고,
  // 관리자가 수동 마감으로 정리할 대상이다.
  expiredOnly?: boolean;
  sort: CampaignSort;
}

export interface AdminCampaignsPage {
  rows: AdminCampaignListRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const LIST_SELECT = {
  id: true,
  campaignType: true,
  paidArticleKind: true,
  city: true,
  theme: true,
  titleKo: true,
  status: true,
  isVisible: true,
  isAlwaysOpen: true,
  applicationEndAt: true,
  visitPeriodStartAt: true,
  visitPeriodEndAt: true,
  visitBlockedDates: true,
  totalSpots: true,
  brand: { select: { businessName: true } },
  _count: { select: { applications: true } },
} satisfies Prisma.CampaignSelect;

function buildWhere(f: AdminCampaignFilters): Prisma.CampaignWhereInput {
  const where: Prisma.CampaignWhereInput = { deletedAt: null };
  if (f.campaignType) where.campaignType = f.campaignType;
  if (f.city) where.city = f.city;
  if (f.theme) where.theme = f.theme;
  if (f.status) where.status = f.status;
  if (f.alwaysOpenOnly) where.isAlwaysOpen = true;
  // applicationEndAt은 @db.Date라 Prisma가 UTC 자정으로 왕복한다 — utcDay로 맞춰야
  // 한다(kstDayStart를 쓰면 +9h가 더해져 판정이 하루 밀린다).
  if (f.expiredOnly) where.applicationEndAt = { lt: utcDay(kstToday()) };
  if (f.q) {
    where.OR = [
      { titleKo: { contains: f.q, mode: 'insensitive' } },
      { brand: { is: { businessName: { contains: f.q, mode: 'insensitive' } } } },
    ];
  }
  return where;
}

function buildOrderBy(sort: CampaignSort): Prisma.CampaignOrderByWithRelationInput[] {
  if (sort === 'default') return [{ createdAt: 'desc' }];
  // 상시모집은 applicationEndAt이 NULL이라 마감일 정렬에서 항상 마지막으로 민다.
  // Postgres 기본값은 asc=NULLS LAST / desc=NULLS FIRST여서 내림차순에서 뒤집히므로
  // 양방향 모두 nulls를 명시해야 한다.
  const direction = sort === 'deadline_asc' ? 'asc' : 'desc';
  return [{ applicationEndAt: { sort: direction, nulls: 'last' } }, { createdAt: 'desc' }];
}

export async function getAdminCampaigns(
  filters: AdminCampaignFilters,
  pagination: { page: number; pageSize: number },
): Promise<AdminCampaignsPage> {
  const where = buildWhere(filters);
  const total = await prisma.campaign.count({ where });

  // Clamp before the page query so a hand-typed ?page=99 doesn't cost a
  // round-trip that returns nothing.
  const totalPages = totalPagesFor(total, pagination.pageSize);
  const page = Math.min(Math.max(1, pagination.page), totalPages);

  const rows = await prisma.campaign.findMany({
    where,
    orderBy: buildOrderBy(filters.sort),
    skip: (page - 1) * pagination.pageSize,
    take: pagination.pageSize,
    select: LIST_SELECT,
  });

  // Spot counts only for the visible page.
  const filled = await getFilledSpotCounts(rows.map((c) => c.id));

  return {
    rows: rows.map((c) => ({
      id: c.id,
      campaignType: c.campaignType,
      paidArticleKind: c.paidArticleKind,
      city: c.city,
      theme: c.theme,
      title: c.titleKo,
      brandName: c.brand?.businessName ?? null,
      status: c.status,
      isVisible: c.isVisible,
      isAlwaysOpen: c.isAlwaysOpen,
      applicationEndAt: c.applicationEndAt ? c.applicationEndAt.toISOString().slice(0, 10) : null,
      visitWindow: visitWindowFromColumns(c),
      totalSpots: c.totalSpots,
      applicantCount: c._count.applications,
      selectedCount: filled.get(c.id) ?? 0,
    })),
    total,
    page,
    pageSize: pagination.pageSize,
    totalPages,
  };
}

// 대시보드 "최근 캠페인" 미리보기 — 같은 행 모양을 그대로 재사용한다.
export async function getRecentCampaigns(take: number): Promise<AdminCampaignListRow[]> {
  const { rows } = await getAdminCampaigns({ sort: 'default' }, { page: 1, pageSize: take });
  return rows;
}

export interface DeletedCampaignRow extends AdminCampaignListRow {
  // ISO date (YYYY-MM-DD) the campaign was soft-deleted on.
  deletedAt: string;
}

// Soft-delete archive for /admin/campaigns/deleted. Newest deletions first.
// Unpaginated on purpose — deletions are rare and the page is a safety net.
export async function getDeletedCampaigns(): Promise<DeletedCampaignRow[]> {
  const rows = await prisma.campaign.findMany({
    where: { deletedAt: { not: null } },
    orderBy: [{ deletedAt: 'desc' }],
    select: { ...LIST_SELECT, deletedAt: true },
  });
  const filled = await getFilledSpotCounts(rows.map((c) => c.id));
  return rows.map((c) => ({
    id: c.id,
    campaignType: c.campaignType,
    paidArticleKind: c.paidArticleKind,
    city: c.city,
    theme: c.theme,
    title: c.titleKo,
    brandName: c.brand?.businessName ?? null,
    status: c.status,
    isVisible: c.isVisible,
    isAlwaysOpen: c.isAlwaysOpen,
    applicationEndAt: c.applicationEndAt ? c.applicationEndAt.toISOString().slice(0, 10) : null,
    visitWindow: visitWindowFromColumns(c),
    totalSpots: c.totalSpots,
    applicantCount: c._count.applications,
    selectedCount: filled.get(c.id) ?? 0,
    // deletedAt is non-null here by the where filter.
    deletedAt: c.deletedAt!.toISOString().slice(0, 10),
  }));
}
