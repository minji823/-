import type { Campaign as DbCampaign, MemberAuditAction } from '@prisma/client';

import {
  parseCampaignExtraSchedules,
  parseCampaignExtraSections,
  parseExtraApplicationFields,
  type ApplicationStatus,
  type CampaignExtraSchedule,
  type CampaignExtraSection,
  type CampaignStatus,
  type CampaignType,
  type City,
  type ExtraApplicationField,
  type PaidArticleKind,
  type ReservationSheetCategory,
  type SocialPlatform,
  type Theme,
} from '@/lib/domain';
import { asVerifiedSocialMap, type VerifiedSocialMap } from '@/lib/domain/verified-social';
import { DEFAULT_LOCALE } from '@/lib/i18n/config';
import { prisma } from '@/lib/prisma';

import { getRecentApplications, type AdminApplicationRow } from './admin-applications';
import { getRecentCampaigns, type AdminCampaignListRow } from './admin-campaigns';
import { withBlogOwnership } from './applicant-view';
import { toDomainCampaign, type CampaignDetail } from './campaigns';

export interface AdminCampaignDetail extends CampaignDetail {
  // True when the campaign is soft-deleted — drives the read-only preview.
  deleted: boolean;
}

// Admin-only campaign detail. Unlike the public getCampaignDetail it applies
// no status or deletedAt filter, so admins can inspect the full detail-page
// content of pending_review / rejected / soft-deleted campaigns. Returns null on miss.
export async function getAdminCampaignDetail(id: string): Promise<AdminCampaignDetail | null> {
  const row = await prisma.campaign.findUnique({
    where: { id },
    include: {
      brand: { select: { businessName: true } },
      _count: { select: { applications: true } },
    },
  });
  if (!row) return null;
  return {
    campaign: toDomainCampaign(row, DEFAULT_LOCALE),
    brandName: row.brand?.businessName ?? null,
    applicantCount: row._count.applications,
    deleted: row.deletedAt !== null,
  };
}

export interface AdminBrandRow {
  id: string;
  businessName: string;
  businessRegistrationNo: string | null;
  verified: boolean;
  contactName: string;
  contactEmail: string;
  campaignCount: number;
  registeredAt: string;
}

export interface AdminDashboardData {
  stats: {
    totalCampaigns: number;
    activeCampaigns: number;
    pendingReviewCampaigns: number;
    totalApplicants: number;
    pendingApplicants: number;
  };
  // 요약 화면은 미리보기만 — 전체 목록은 /admin/campaigns, /admin/applications.
  recentCampaigns: AdminCampaignListRow[];
  recentApplications: AdminApplicationRow[];
}

// Raw per-locale campaign shape for the admin edit form (all three languages,
// unresolved) + the non-localized settings. Dates are YYYY-MM-DD strings.
export interface CampaignEdit {
  id: string;
  // 이 캠페인에 접수된 신청 수. 폼이 저장하는 값이 아니라, 진행 중인 신청이 있는
  // 캠페인을 다른 업체의 캠페인으로 교체하려 할 때 확인을 받기 위한 근거다.
  // 복제(mode 'create') 화면에서도 같은 조회를 쓰지만 거기서는 보지 않는다.
  applicationCount: number;
  // 폼이 편집하는 값은 아니다 — 하단 [캠페인 마감]/[모집 재개] 버튼이 무엇을 그릴지
  // 정하는 데만 쓴다. 상태 전이는 전용 액션(close/reopenCampaignAction)이 맡고
  // updateCampaignAction은 status를 건드리지 않는다.
  status: CampaignStatus;
  campaignType: CampaignType;
  city: City;
  theme: Theme;
  paidArticleKind?: PaidArticleKind;
  titleKo: string;
  titleEn: string;
  titleVi: string;
  introKo: string;
  introEn: string;
  introVi: string;
  businessNameKo: string;
  businessNameEn: string;
  businessNameVi: string;
  isAlwaysOpen: boolean;
  applicationStartAt?: string;
  applicationEndAt?: string;
  announceAt?: string;
  contentStartAt?: string;
  contentEndAt?: string;
  // 이용 가능 기간 · 이용 불가 날짜. isAlwaysOpen과 무관하게 값을 가질 수 있다.
  visitPeriodStartAt?: string;
  visitPeriodEndAt?: string;
  visitBlockedDates: string[];
  thumbnailUrl?: string;
  detailImageUrls: string[];
  requiredKeywords: string[];
  requiredHashtags: string[];
  paidArticleFee?: number;
  // 한 줄 요약은 본문과 같은 성격이라 편집 폼에서도 로케일별 원본을 그대로 받는다.
  contentGuideSummaryKo?: string;
  contentGuideSummaryEn?: string;
  contentGuideSummaryVi?: string;
  totalSpots: number;
  // 기준인원·자사몰 링크 — 인원을 받는 유형에서만 값이 있다(기자단은 undefined).
  baseHeadcount?: number;
  storeUrl?: string;
  collectsApplicantTime: boolean;
  requiredSocials: SocialPlatform[];
  requirementsBodyKo?: unknown;
  requirementsBodyEn?: unknown;
  requirementsBodyVi?: unknown;
  benefitsBodyKo?: unknown;
  benefitsBodyEn?: unknown;
  benefitsBodyVi?: unknown;
  contentGuideBodyKo?: unknown;
  contentGuideBodyEn?: unknown;
  contentGuideBodyVi?: unknown;
  linksBodyKo?: unknown;
  linksBodyEn?: unknown;
  linksBodyVi?: unknown;
  noticeBodyKo?: unknown;
  noticeBodyEn?: unknown;
  noticeBodyVi?: unknown;
  visitReservationBodyKo?: unknown;
  visitReservationBodyEn?: unknown;
  visitReservationBodyVi?: unknown;
  showMap: boolean;
  mapQuery?: string;
  // 예약 담당자 id. undefined = 미지정. reservationOptOut이면 「예약 요청 안 함」.
  reservationManagerId?: string;
  reservationOptOut: boolean;
  // 예약 현황 시트 카테고리. undefined = 미지정.
  reservationSheetCategory?: ReservationSheetCategory;
  // 편집 폼은 3개 언어를 모두 편집하므로 **로케일 해석 전** 저장 형태로 내린다.
  // 다만 unknown을 그대로 내리지 않고 파서를 한 번 태운다: 본문 JSON은 "raw"가 곧
  // 로케일별 컬럼이고 BlockNote 문서라 우리가 해석할 게 없지만, 이쪽은 스키마 없는
  // JSON이라 폼이 붙일 타입이 필요하다. 공개 경로와 같은 파서를 쓰므로 두 화면이
  // "무엇이 유효한가"에 대해 어긋나지 않는다.
  extraSchedules: CampaignExtraSchedule[];
  extraSections: CampaignExtraSection[];
  // 신청 폼 커스텀 정의. id를 포함한 채로 내린다 — 폼이 그 id를 그대로 다시 보내야
  // 기존 답변(Application.extraAnswers)과의 연결이 유지된다.
  extraApplicationFields: ExtraApplicationField[];
  extraConfirmationFields: ExtraApplicationField[];
}

const dateStr = (d: Date | null): string | undefined =>
  d ? d.toISOString().slice(0, 10) : undefined;

function toCampaignEdit(c: DbCampaign, applicationCount: number): CampaignEdit {
  return {
    id: c.id,
    applicationCount,
    status: c.status,
    campaignType: c.campaignType,
    city: c.city,
    theme: c.theme,
    paidArticleKind: c.paidArticleKind ?? undefined,
    titleKo: c.titleKo,
    titleEn: c.titleEn ?? '',
    titleVi: c.titleVi ?? '',
    introKo: c.introKo,
    introEn: c.introEn ?? '',
    introVi: c.introVi ?? '',
    businessNameKo: c.businessNameKo,
    businessNameEn: c.businessNameEn ?? '',
    businessNameVi: c.businessNameVi ?? '',
    isAlwaysOpen: c.isAlwaysOpen,
    applicationStartAt: dateStr(c.applicationStartAt),
    applicationEndAt: dateStr(c.applicationEndAt),
    announceAt: dateStr(c.announceAt),
    contentStartAt: dateStr(c.contentStartAt),
    contentEndAt: dateStr(c.contentEndAt),
    visitPeriodStartAt: dateStr(c.visitPeriodStartAt),
    visitPeriodEndAt: dateStr(c.visitPeriodEndAt),
    visitBlockedDates: c.visitBlockedDates,
    thumbnailUrl: c.thumbnailUrl ?? undefined,
    detailImageUrls: c.detailImageUrls,
    requiredKeywords: c.requiredKeywords,
    requiredHashtags: c.requiredHashtags,
    paidArticleFee: c.paidArticleFee ?? undefined,
    contentGuideSummaryKo: c.contentGuideSummaryKo ?? undefined,
    contentGuideSummaryEn: c.contentGuideSummaryEn ?? undefined,
    contentGuideSummaryVi: c.contentGuideSummaryVi ?? undefined,
    totalSpots: c.totalSpots,
    baseHeadcount: c.baseHeadcount ?? undefined,
    storeUrl: c.storeUrl ?? undefined,
    collectsApplicantTime: c.collectsApplicantTime,
    requiredSocials: c.requiredSocials,
    requirementsBodyKo: c.requirementsBodyKo ?? undefined,
    requirementsBodyEn: c.requirementsBodyEn ?? undefined,
    requirementsBodyVi: c.requirementsBodyVi ?? undefined,
    benefitsBodyKo: c.benefitsBodyKo ?? undefined,
    benefitsBodyEn: c.benefitsBodyEn ?? undefined,
    benefitsBodyVi: c.benefitsBodyVi ?? undefined,
    contentGuideBodyKo: c.contentGuideBodyKo ?? undefined,
    contentGuideBodyEn: c.contentGuideBodyEn ?? undefined,
    contentGuideBodyVi: c.contentGuideBodyVi ?? undefined,
    linksBodyKo: c.linksBodyKo ?? undefined,
    linksBodyEn: c.linksBodyEn ?? undefined,
    linksBodyVi: c.linksBodyVi ?? undefined,
    noticeBodyKo: c.noticeBodyKo ?? undefined,
    noticeBodyEn: c.noticeBodyEn ?? undefined,
    noticeBodyVi: c.noticeBodyVi ?? undefined,
    visitReservationBodyKo: c.visitReservationBodyKo ?? undefined,
    visitReservationBodyEn: c.visitReservationBodyEn ?? undefined,
    visitReservationBodyVi: c.visitReservationBodyVi ?? undefined,
    showMap: c.showMap,
    mapQuery: c.mapQuery ?? undefined,
    reservationManagerId: c.reservationManagerId ?? undefined,
    reservationOptOut: c.reservationOptOut,
    reservationSheetCategory: c.reservationSheetCategory ?? undefined,
    extraSchedules: parseCampaignExtraSchedules(c.extraSchedules),
    extraSections: parseCampaignExtraSections(c.extraSections),
    extraApplicationFields: parseExtraApplicationFields(c.extraApplicationFields),
    extraConfirmationFields: parseExtraApplicationFields(c.extraConfirmationFields),
  };
}

// Single-campaign fetch for the edit form. Unlike the public
// getCampaignDetail, this doesn't filter on status — admin needs to edit
// pending / rejected campaigns too. Returns the raw per-locale
// columns so the form can edit all three languages. Null on miss.
export async function getAdminCampaign(id: string): Promise<CampaignEdit | null> {
  const c = await prisma.campaign.findFirst({
    where: { id, deletedAt: null },
    include: { _count: { select: { applications: true } } },
  });
  if (!c) return null;
  return toCampaignEdit(c, c._count.applications);
}

// Standalone listing for /admin/brands. Same projection as the brand chunk
// inside getAdminDashboardData but doesn't drag in campaigns/applicants.
export async function getAdminBrands(): Promise<AdminBrandRow[]> {
  const brands = await prisma.brand.findMany({
    orderBy: [{ createdAt: 'desc' }],
    include: {
      profile: { select: { name: true, email: true } },
      _count: { select: { campaigns: true } },
    },
  });
  return brands.map((b) => ({
    id: b.id,
    businessName: b.businessName,
    businessRegistrationNo: b.businessRegistrationNo,
    verified: b.verified,
    contactName: b.profile.name,
    contactEmail: b.profile.email,
    campaignCount: b._count.campaigns,
    registeredAt: b.createdAt.toISOString().slice(0, 10),
  }));
}

// ---------------------------------------------------------------------------
// 회원(influencer) 관리 — /admin/members
// ---------------------------------------------------------------------------

// 계정 상태는 활성/탈퇴만. 블랙리스트는 이와 별개 차원(활성·탈퇴 어느 쪽이든
// 블랙리스트일 수 있음)이라 별도 boolean으로 관리한다.
export type MemberStatus = 'active' | 'withdrawn';

export interface AdminMemberRow {
  id: string;
  name: string;
  // 탈퇴 회원은 라이브 email/phone이 tombstone되므로 아카이브된 원본을 노출.
  email: string;
  phone: string | null;
  mannerScore: number | null;
  applicationCount: number;
  status: MemberStatus;
  blacklisted: boolean;
  withdrawn: boolean;
  registeredAt: string;
}

// 탈퇴 여부에 따라 표시용 연락처를 고른다. 탈퇴 시 deletedEmail/deletedPhone에
// 원본을 보관하고 라이브 컬럼은 tombstone하므로, 어드민 화면에는 원본을 보여준다.
function memberContact(p: {
  email: string;
  phone: string | null;
  deletedAt: Date | null;
  deletedEmail: string | null;
  deletedPhone: string | null;
}): { email: string; phone: string | null } {
  if (p.deletedAt) {
    return { email: p.deletedEmail ?? p.email, phone: p.deletedPhone ?? p.phone };
  }
  return { email: p.email, phone: p.phone };
}

function memberStatus(p: { deletedAt: Date | null }): MemberStatus {
  return p.deletedAt ? 'withdrawn' : 'active';
}

// 전역 회원(인플루언서) 목록. 탈퇴·블랙리스트 포함(상태로 구분). AdminBrands와
// 동일한 flat DTO 패턴.
//
// onboarded=false는 제외한다 — 카카오 OAuth는 사용자가 가입을 마치기 전에 이미
// auth.users + profiles 행을 만들기 때문에(통합 화면에서 이탈하면 그대로 남는다)
// "가입 중"인 행이 연락처 빈 유령 회원으로 보였다. 회원이 되는 시점은 온보딩
// 완료다. 남은 행은 지우지 않고 그대로 두되(나중에 이어서 통합할 수 있어야 한다)
// requireOnboarded가 열람 외 모든 기능을 막아 무해한 상태로 유지한다.
export async function getAdminMembers(): Promise<AdminMemberRow[]> {
  const members = await prisma.profile.findMany({
    where: { role: 'influencer', onboarded: true },
    orderBy: [{ createdAt: 'desc' }],
    include: {
      influencer: { select: { mannerScore: true } },
      _count: { select: { applications: true } },
    },
  });
  return members.map((m) => {
    const contact = memberContact(m);
    return {
      id: m.id,
      name: m.name,
      email: contact.email,
      phone: contact.phone,
      mannerScore: m.influencer?.mannerScore ?? null,
      applicationCount: m._count.applications,
      status: memberStatus(m),
      blacklisted: m.blacklistedAt !== null,
      withdrawn: m.deletedAt !== null,
      registeredAt: m.createdAt.toISOString().slice(0, 10),
    };
  });
}

export interface AdminMemberApplication {
  id: string;
  campaignId: string;
  campaignTitle: string;
  status: ApplicationStatus;
  visitDate: string | null;
  appliedAt: string;
}

export interface AdminMemberAuditEntry {
  id: string;
  action: MemberAuditAction;
  actorName: string;
  detail: Record<string, unknown> | null;
  // 날짜+시간 (YYYY-MM-DD HH:mm).
  at: string;
}

export interface AdminMemberDetail {
  id: string;
  name: string;
  // 로그인 아이디. 탈퇴 회원은 tombstone 대신 아카이브 원본을 보여준다.
  email: string;
  // 회원이 마이페이지에서 지정한 연락용 주소. 탈퇴해도 tombstone하지 않는다.
  contactEmail: string | null;
  phone: string | null;
  role: string;
  mannerScore: number | null;
  // Influencer 위성 레코드 id (매너온도 조정 대상). 없을 수 있음.
  influencerId: string | null;
  // 회원이 「내 정보」에 등록한 소셜 채널의 현재 스냅샷(지원자 화면과 같은 값).
  // 블로그는 소유권 인증이 현재 URL과 맞을 때 ownershipVerified가 켜진다.
  socials: VerifiedSocialMap;
  adminMemo: string | null;
  blacklisted: boolean;
  blacklistReason: string | null;
  withdrawn: boolean;
  withdrawnAt: string | null;
  registeredAt: string;
  applications: AdminMemberApplication[];
  auditLogs: AdminMemberAuditEntry[];
}

// KST(UTC+9) 기준 'YYYY-MM-DD HH:mm' 포맷. 이력 표시에 시각까지 필요해 별도 처리.
function formatKstDateTime(d: Date): string {
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const iso = kst.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

// 회원 상세 — 어드민 전용이므로 매너온도·메모·블랙리스트 전부 노출한다.
// 신청내역은 최신순. 반환 null이면 not found.
export async function getAdminMemberDetail(id: string): Promise<AdminMemberDetail | null> {
  const [m, auditRows] = await Promise.all([
    prisma.profile.findUnique({
      where: { id },
      include: {
        influencer: {
          select: {
            id: true,
            mannerScore: true,
            blogUrl: true,
            verifiedSocials: true,
            blogOwnership: { select: { blogId: true, verifiedAt: true } },
          },
        },
        applications: {
          orderBy: [{ appliedAt: 'desc' }],
          include: { campaign: { select: { id: true, titleKo: true } } },
        },
      },
    }),
    prisma.memberAuditLog.findMany({
      where: { profileId: id },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
    }),
  ]);
  if (!m) return null;

  const contact = memberContact(m);
  return {
    id: m.id,
    name: m.name,
    email: contact.email,
    contactEmail: m.contactEmail,
    phone: contact.phone,
    role: m.role,
    mannerScore: m.influencer?.mannerScore ?? null,
    influencerId: m.influencer?.id ?? null,
    socials: withBlogOwnership(
      asVerifiedSocialMap(m.influencer?.verifiedSocials),
      m.influencer?.blogOwnership ?? null,
      m.influencer?.blogUrl ?? null,
    ),
    adminMemo: m.adminMemo,
    blacklisted: m.blacklistedAt !== null,
    blacklistReason: m.blacklistReason,
    withdrawn: m.deletedAt !== null,
    withdrawnAt: m.deletedAt ? m.deletedAt.toISOString().slice(0, 10) : null,
    registeredAt: m.createdAt.toISOString().slice(0, 10),
    applications: m.applications.map((a) => ({
      id: a.id,
      campaignId: a.campaignId,
      campaignTitle: a.campaign.titleKo,
      status: a.status as ApplicationStatus,
      visitDate: a.visitDate ? a.visitDate.toISOString().slice(0, 10) : null,
      appliedAt: a.appliedAt.toISOString().slice(0, 10),
    })),
    auditLogs: auditRows.map((log) => ({
      id: log.id,
      action: log.action,
      actorName: log.actorName,
      detail:
        log.detail && typeof log.detail === 'object' && !Array.isArray(log.detail)
          ? (log.detail as Record<string, unknown>)
          : null,
      at: formatKstDateTime(log.createdAt),
    })),
  };
}

// 대시보드 미리보기 건수. 캠페인 행은 제목+입점사 2줄이고 지원내역 행은 1줄이라,
// 같은 건수로 맞추면 두 카드 높이가 크게 어긋난다.
const RECENT_CAMPAIGNS_SIZE = 5;
const RECENT_APPLICATIONS_SIZE = 7;

// 요약 화면 전용. 예전에는 전체 캠페인과 전체 입점사를 통째로 불러 JS filter로
// 통계를 셌는데, 목록이 각자 전용 페이지로 빠지면서 그럴 이유가 사라졌다.
// 이제는 카운트 5개 + take:5 미리보기 두 개뿐이다.
export async function getAdminDashboardData(): Promise<AdminDashboardData> {
  const liveCampaign = { deletedAt: null } as const;
  const [
    totalCampaigns,
    activeCampaigns,
    pendingReviewCampaigns,
    totalApplicants,
    pendingApplicants,
    recentCampaigns,
    recentApplications,
  ] = await Promise.all([
    prisma.campaign.count({ where: liveCampaign }),
    prisma.campaign.count({ where: { ...liveCampaign, status: 'active' } }),
    prisma.campaign.count({ where: { ...liveCampaign, status: 'pending_review' } }),
    prisma.application.count(),
    prisma.application.count({ where: { status: 'pending' } }),
    getRecentCampaigns(RECENT_CAMPAIGNS_SIZE),
    getRecentApplications(RECENT_APPLICATIONS_SIZE),
  ]);

  return {
    stats: {
      totalCampaigns,
      activeCampaigns,
      pendingReviewCampaigns,
      totalApplicants,
      pendingApplicants,
    },
    recentCampaigns,
    recentApplications,
  };
}
