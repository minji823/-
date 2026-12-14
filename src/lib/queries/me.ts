import {
  asVerifiedSocialMap,
  blogCodeExpiresAt,
  consumesScheduleChangeQuota,
  formatKstDueDate,
  isBlogCodeExpired,
  isReturnDeadlinePassed,
  parseExtraApplicationAnswers,
  parseExtraApplicationFields,
  parseUsageFiles,
  resolveExtraAnswerViews,
  returnDaysLeft,
  toPublicApplicationView,
  type Application,
  type ApplicationChangeOutcome,
  type ApplicationChangeSnapshot,
  type ApplicationChangeStatus,
  type ApplicationChangeSummary,
  type ApplicationChangeType,
  type ApplicationNoticeSummary,
  type ApplicationStatus,
  type Campaign,
  type ExtraApplicationAnswer,
  type ExtraApplicationAnswerView,
  type PublicApplicationChangeEntry,
  type PublicApplicationNoticeEntry,
  type PublicApplicationView,
  type ReturnContent,
  type VerifiedSocialMap,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';
import { extractNaverBlogId } from '@/lib/naver-blog';
import { prisma } from '@/lib/prisma';

import { toDomainCampaign } from './campaigns';
import { toReturnContentView } from './return-content-view';

// 마이페이지 "내 정보" 탭용 본인 프로필 view. 인플루언서 본인이 보고 수정하는
// 필드만 — 매너 온도는 절대 포함하지 않는다 (CLAUDE.md §3/§7). 블로그/인스타
// URL은 Influencer 행이 있을 때만(최초 신청 시 생성).
// 블로그 소유권 인증 상태 — 마이페이지 인증 UI가 읽는다. none(미발급)/pending
// (코드 발급, 미인증)/verified(현재 blogUrl과 일치하는 인증 완료).
export interface BlogOwnershipStatus {
  status: 'none' | 'pending' | 'verified';
  code: string | null;
  // pending일 때 코드가 만료되는 시각(ISO). 화면이 남은 시간을 세고, 지나면
  // 스스로 'none'(발급 전)처럼 보이게 하는 근거다.
  expiresAt: string | null;
}

export interface MyProfileInfo {
  name: string;
  // 로그인 아이디. 화면에서는 「아이디」로 부른다 — 합성 주소(카카오 전용)면
  // 실주소가 아니므로 그대로 노출하지 않는다(isSyntheticEmail).
  email: string;
  // 운영팀이 연락할 주소. email과 별개로 사용자가 자유 편집한다.
  contactEmail: string | null;
  phone: string | null;
  blogUrl: string | null;
  instagramUrl: string | null;
  youtubeUrl: string | null;
  verifiedSocials: VerifiedSocialMap;
  blogOwnership: BlogOwnershipStatus;
}

export async function getMyProfileInfo(profileId: string): Promise<MyProfileInfo | null> {
  const row = await prisma.profile.findUnique({
    where: { id: profileId },
    select: {
      name: true,
      email: true,
      contactEmail: true,
      phone: true,
      influencer: {
        select: {
          blogUrl: true,
          instagramUrl: true,
          youtubeUrl: true,
          verifiedSocials: true,
          blogOwnership: {
            select: { blogId: true, code: true, codeIssuedAt: true, verifiedAt: true },
          },
        },
      },
    },
  });
  if (!row) return null;

  const blogUrl = row.influencer?.blogUrl ?? null;
  const ownership = row.influencer?.blogOwnership ?? null;
  // 현재 blogUrl과 인증 레코드의 blogId가 일치할 때만 유효한 상태로 본다
  // (블로그를 바꾸면 재인증 필요).
  const blogIdMatches = ownership ? ownership.blogId === extractNaverBlogId(blogUrl ?? '') : false;
  // 만료된 코드는 **없는 것으로 취급한다**. 예전에는 만료를 검증 시점에만 보고
  // 읽는 쪽이 무시해서, 한 번 발급하고 중단하면 죽은 코드가 접속할 때마다 계속
  // 떠 있었다 — 쓸 수도 없는 값이 화면만 차지했다.
  const expiresAt = blogCodeExpiresAt(ownership?.codeIssuedAt);
  const pendingAlive =
    !!ownership?.code && !!expiresAt && !isBlogCodeExpired(ownership.codeIssuedAt, new Date());
  const blogOwnership: BlogOwnershipStatus =
    !ownership || !blogIdMatches
      ? { status: 'none', code: null, expiresAt: null }
      : ownership.verifiedAt
        ? { status: 'verified', code: null, expiresAt: null }
        : pendingAlive
          ? { status: 'pending', code: ownership.code, expiresAt: expiresAt!.toISOString() }
          : { status: 'none', code: null, expiresAt: null };

  // 소유권 인증 완료면 blog 스냅샷에 주입 → VerifiedSocialRow가 초록 "인증됨" 표시.
  const verifiedSocials = asVerifiedSocialMap(row.influencer?.verifiedSocials);
  if (blogOwnership.status === 'verified' && verifiedSocials.blog) {
    verifiedSocials.blog = { ...verifiedSocials.blog, ownershipVerified: true };
  }

  return {
    name: row.name,
    email: row.email,
    contactEmail: row.contactEmail,
    phone: row.phone,
    blogUrl,
    instagramUrl: row.influencer?.instagramUrl ?? null,
    youtubeUrl: row.influencer?.youtubeUrl ?? null,
    verifiedSocials,
    blogOwnership,
  };
}

const EMPTY_CHANGE_SUMMARY: ApplicationChangeSummary = {
  penaltyWaived: false,
  approvedScheduleChanges: 0,
};

// 여러 신청의 변경 이력을 한 번에 읽어 신청별로 요약한다. 신청마다 관계를 각각
// 걸면 목록 한 화면에 쿼리가 신청 수만큼 늘어나고, Prisma는 같은 관계를 조건별로
// 여러 번(대기 건 / 승인 건) 담을 수도 없다. 한 번 읽어 JS에서 나눈다.
type ChangeRow = {
  type: ApplicationChangeType;
  status: ApplicationChangeStatus;
  requestedByInfluencer: boolean;
  after: unknown;
  reason: string | null;
  rejectReason: string | null;
  confirmedVisitDate: Date | null;
};

// 최신 이력 한 건을 인플루언서에게 보여줄 안내로 바꾼다. 해당 없으면 undefined.
function toOutcome(row: ChangeRow): ApplicationChangeOutcome | undefined {
  const requestedVisitDate = (row.after as { visitDate?: string } | null)?.visitDate;
  const confirmed = row.confirmedVisitDate?.toISOString().slice(0, 10);

  if (row.type === 'unavailable_notice') {
    return { kind: 'unavailable_notice', reason: row.reason ?? '' };
  }
  if (row.type === 'schedule_adjust' && confirmed) {
    return { kind: 'schedule_adjusted', confirmedVisitDate: confirmed };
  }
  if (row.type === 'schedule_change_request') {
    if (row.status === 'rejected') {
      return { kind: 'schedule_rejected', requestedVisitDate, reason: row.rejectReason ?? '' };
    }
    if (row.status === 'approved' && confirmed) {
      return { kind: 'schedule_approved', confirmedVisitDate: confirmed, requestedVisitDate };
    }
  }
  return undefined;
}

async function changeSummaries(
  applicationIds: string[],
): Promise<Map<string, ApplicationChangeSummary>> {
  const summaries = new Map<string, ApplicationChangeSummary>();
  if (applicationIds.length === 0) return summaries;

  const rows = await prisma.applicationChange.findMany({
    where: { applicationId: { in: applicationIds } },
    // 최신순 — 각 신청의 첫 행이 곧 "마지막 변경"이 된다.
    orderBy: { createdAt: 'desc' },
    select: {
      applicationId: true,
      type: true,
      status: true,
      penaltyWaived: true,
      requestedByInfluencer: true,
      after: true,
      reason: true,
      rejectReason: true,
      confirmedVisitDate: true,
    },
  });

  for (const row of rows) {
    const current = summaries.get(row.applicationId) ?? { ...EMPTY_CHANGE_SUMMARY };
    if (current.latestType === undefined) {
      current.latestType = row.type;
      current.penaltyWaived = row.penaltyWaived;
      current.latestOutcome = toOutcome(row);
    }
    // 관리자가 대행한 조정(schedule_adjust + 본인 요청)도 1회를 소진한다 —
    // 판정은 도메인 한 곳에 두어 서버 검증과 화면이 갈리지 않게 한다.
    if (consumesScheduleChangeQuota(row)) current.approvedScheduleChanges += 1;
    if (row.type === 'schedule_change_request') {
      // 처리할 수 없게 된 요청은 상태 전이 시점에 voided로 닫히므로(끝난 건에
      // 대기 행이 남지 않는다) 여기서 지원 상태를 다시 보지 않는다.
      if (row.status === 'pending') {
        const after = row.after as { visitDate?: string; applicantTime?: string | null } | null;
        current.pendingScheduleChange = {
          visitDate: after?.visitDate ?? '',
          applicantTime: after?.applicantTime ?? undefined,
        };
      }
    }
    summaries.set(row.applicationId, current);
  }
  return summaries;
}

// 목록 카드의 「운영팀 안내」 줄에 쓸 건수 + 최신 안내의 제목·시각. changeSummaries와
// 같은 배치 패턴이다 — 카드마다 세면 N+1이 되므로 한 번에 읽고 Map으로 되돌린다.
// 건수만 필요하면 groupBy로 세면 되지만, 최신 한 건의 값도 함께 필요해 최신순으로
// 한 번 읽고 JS에서 나눈다(지원건당 몇 줄 수준이다).
// 회수된 안내(deletedAt)는 세지 않는다: 인플루언서 화면에서 사라져야 하므로 건수도
// 함께 줄어야 한다.
async function noticeSummaries(
  applicationIds: string[],
): Promise<Map<string, ApplicationNoticeSummary>> {
  const summaries = new Map<string, ApplicationNoticeSummary>();
  if (applicationIds.length === 0) return summaries;

  const rows = await prisma.applicationNotice.findMany({
    where: { applicationId: { in: applicationIds }, deletedAt: null },
    // 최신순 — 각 지원건의 첫 행이 곧 "최근 안내"가 된다.
    orderBy: { createdAt: 'desc' },
    select: { applicationId: true, title: true, createdAt: true },
  });

  for (const row of rows) {
    const current = summaries.get(row.applicationId);
    if (current) current.count += 1;
    else
      summaries.set(row.applicationId, {
        count: 1,
        latestTitle: row.title,
        latestAt: row.createdAt.toISOString(),
      });
  }
  return summaries;
}

// Influencer's own applications, joined with the campaign they applied to
// and any return content they've already submitted. Manner score and
// other admin-only fields never enter this view — toPublicApplicationView
// enforces that boundary.
export async function getMyApplications(
  influencerId: string,
  locale: Locale,
): Promise<PublicApplicationView[]> {
  const apps = await prisma.application.findMany({
    where: { influencerId },
    orderBy: { appliedAt: 'desc' },
    include: { campaign: true, returnContent: true },
  });

  const applicationIds = apps.map((a) => a.id);
  const summaries = await changeSummaries(applicationIds);
  const notices = await noticeSummaries(applicationIds);

  return apps.map((a) =>
    toPublicApplicationView({
      application: {
        id: a.id,
        campaignId: a.campaignId,
        influencerId: a.influencerId,
        visitDate: a.visitDate.toISOString().slice(0, 10),
        applicantTime: a.applicantTime ?? undefined,
        numAdults: a.numAdults,
        numChildren: a.numChildren,
        appliedAt: a.appliedAt.toISOString(),
        status: a.status,
        // 카드의 「확정정보 재제출 필요」 뱃지가 이 값을 읽는다.
        confirmationReviewStatus: a.confirmationReviewStatus ?? undefined,
        contentDueAt: a.contentDueAt?.toISOString(),
      },
      campaign: toDomainCampaign(a.campaign, locale),
      // 목록 카드는 이력을 그리지 않으므로 이력을 읽지 않는다(빈 배열 → attempt 1).
      returnContent: toReturnContentView(a.returnContent),
      // 활성 로케일로 해석한 추가 답변(정의 순서, 미응답 포함) + 수정 창용 원본.
      extraAnswers: resolveExtraAnswerViews(
        parseExtraApplicationFields(a.campaign.extraApplicationFields),
        parseExtraApplicationAnswers(a.extraAnswers),
        (v) => pickLocale(locale, v),
      ),
      rawExtraAnswers: parseExtraApplicationAnswers(a.extraAnswers),
      confirmationAnswers: resolveExtraAnswerViews(
        parseExtraApplicationFields(a.campaign.extraConfirmationFields),
        parseExtraApplicationAnswers(a.confirmationAnswers),
        (v) => pickLocale(locale, v),
      ),
      rawConfirmationAnswers: parseExtraApplicationAnswers(a.confirmationAnswers),
      changeSummary: summaries.get(a.id) ?? EMPTY_CHANGE_SUMMARY,
      // 안내가 없으면 undefined로 둔다 — 카드가 줄 자체를 그리지 않는다.
      noticeSummary: notices.get(a.id),
    }),
  );
}

// 1:1 문의 작성 시 "관련 지원내역"으로 고를 수 있는 목록. 문의를 신청 건에
// 연결해두면 운영자가 본문의 캠페인명을 읽고 지원내역에서 찾아 헤매지 않는다.
// 목록에 필요한 최소 필드만 읽는다 — getMyApplications는 캠페인 전체·리턴
// 콘텐츠·변경 이력까지 끌고 와 이 용도엔 과하다.
export interface MyApplicationOption {
  id: string;
  campaignTitle: string;
  visitDate: string;
  status: ApplicationStatus;
}

export async function getMyApplicationOptions(
  profileId: string,
  locale: Locale,
): Promise<MyApplicationOption[]> {
  const rows = await prisma.application.findMany({
    where: { influencerId: profileId },
    orderBy: { appliedAt: 'desc' },
    select: {
      id: true,
      visitDate: true,
      status: true,
      campaign: { select: { titleKo: true, titleEn: true, titleVi: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    campaignTitle: pickLocale(locale, {
      ko: row.campaign.titleKo,
      en: row.campaign.titleEn,
      vi: row.campaign.titleVi,
    }),
    visitDate: row.visitDate.toISOString().slice(0, 10),
    status: row.status,
  }));
}

// 리턴 제출 마감 리마인더 — 인플루언서 본인의 awaiting_return 신청 중 마감일이
// 설정된 건을 마감 임박 순으로. 마이페이지 뱃지(전체 건수)·로그인 모달·임박
// 텍스트가 공유한다. overdue/daysLeft로 소비측에서 임박 여부를 판단한다.
//
// **마감이 지난 건도 걸러내지 않는다** — 제출 폼이 계속 열려 있으므로 여전히
// 「해야 할 일」이다(2026-08-24 결정). 예전에는 소비측이 expired를 필터링해서,
// 폼은 열렸는데 뱃지·독촉만 조용해지는 구멍이 생겼다.
export interface ReturnReminder {
  applicationId: string;
  campaignTitle: string;
  dueDate: string;
  // 마감일까지 남은 달력 일수(KST). 음수면 그만큼 지났다.
  daysLeft: number;
  overdue: boolean;
}

export async function getReturnReminders(profileId: string): Promise<ReturnReminder[]> {
  const apps = await prisma.application.findMany({
    where: { influencerId: profileId, status: 'awaiting_return', contentDueAt: { not: null } },
    include: { campaign: { select: { titleKo: true } } },
  });
  const now = new Date();
  return apps
    .map((a) => {
      const iso = a.contentDueAt!.toISOString();
      return {
        applicationId: a.id,
        // Reminder label — influencers are predominantly Korean, so the ko
        // title is used here rather than threading locale into every caller.
        campaignTitle: a.campaign.titleKo,
        dueDate: formatKstDueDate(iso),
        daysLeft: returnDaysLeft(iso, now),
        overdue: isReturnDeadlinePassed(iso, now),
      };
    })
    .sort((x, y) => x.daysLeft - y.daysLeft);
}

// Single-application detail for /me/applications/[id]. Unlike getMyApplications
// which trims the campaign down to the PublicApplicationView pick, this returns
// the full Campaign so the detail page can show thumbnail / period / business
// name. Authorization happens by filtering on the caller's influencerId — a
// missing match returns null and the page renders notFound().
export interface MyApplicationDetail {
  application: Application;
  campaign: Campaign;
  returnContent?: ReturnContent;
  changeSummary: ApplicationChangeSummary;
  // 이 지원건의 변경 이력(최신순). 본인이 볼 값만 — 관리자 메모·처리자 이름 제외.
  changeHistory: PublicApplicationChangeEntry[];
  // 운영팀·입점사가 보낸 특이사항 안내(최신순). 회수된 건은 담기지 않는다.
  // 이력과 달리 상세에서 **본문까지** 읽는다 — 안내는 읽히려고 보낸 것이다.
  notices: PublicApplicationNoticeEntry[];
  // 캠페인이 정의한 추가 수집 필드의 답변(정의 순서, 미응답 포함). 활성 로케일 해석 완료.
  extraAnswers: ExtraApplicationAnswerView[];
  // 수정 창이 초안을 복원하는 데 쓰는 원본 답변.
  rawExtraAnswers: ExtraApplicationAnswer[];
  confirmationAnswers: ExtraApplicationAnswerView[];
  rawConfirmationAnswers: ExtraApplicationAnswer[];
}

export async function getMyApplication(
  applicationId: string,
  profileId: string,
  locale: Locale,
): Promise<MyApplicationDetail | null> {
  const row = await prisma.application.findFirst({
    where: { id: applicationId, influencerId: profileId },
    include: {
      campaign: { include: { _count: { select: { applications: true } } } },
      returnContent: true,
      // 상세에서 제출 이력을 보여준다(최신순).
      returnHistory: { orderBy: { attempt: 'desc' } },
      changes: { orderBy: { createdAt: 'desc' } },
      // 회수된 안내는 인플루언서에게 보이지 않는다(RLS 정책도 같은 조건이다).
      notices: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!row) return null;

  const summaries = await changeSummaries([row.id]);
  return {
    application: {
      id: row.id,
      campaignId: row.campaignId,
      influencerId: row.influencerId,
      visitDate: row.visitDate.toISOString().slice(0, 10),
      applicantTime: row.applicantTime ?? undefined,
      numAdults: row.numAdults,
      numChildren: row.numChildren,
      appliedAt: row.appliedAt.toISOString(),
      status: row.status,
      confirmationReviewStatus: row.confirmationReviewStatus ?? undefined,
      // 재제출 사유는 상세에서만 그린다 — 목록 카드는 뱃지까지다.
      confirmationReviewNote: row.confirmationReviewNote ?? undefined,
      contentDueAt: row.contentDueAt?.toISOString(),
      // 리턴 제출 화면의 「사진 다운로드」 섹션이 쓴다. 목록(getMyApplications)에는
      // 담지 않는다 — 카드에 그리지 않는 값이다.
      contentAssetUrls: row.contentAssetUrls,
      // 관리자·입점사가 전달한 이용권과 안내 문구. 위와 같이 상세에서만 쓴다.
      // files는 공개 URL이 아니라 비공개 버킷 경로 — 화면이 누를 때 서명 URL을 받는다.
      usageFiles: parseUsageFiles(row.usageFiles),
      usageNote: row.usageNote ?? undefined,
      usageInfoUpdatedAt: row.usageInfoUpdatedAt?.toISOString(),
    },
    campaign: toDomainCampaign(row.campaign, locale),
    returnContent: toReturnContentView(row.returnContent, row.returnHistory),
    extraAnswers: resolveExtraAnswerViews(
      parseExtraApplicationFields(row.campaign.extraApplicationFields),
      parseExtraApplicationAnswers(row.extraAnswers),
      (v) => pickLocale(locale, v),
    ),
    rawExtraAnswers: parseExtraApplicationAnswers(row.extraAnswers),
    confirmationAnswers: resolveExtraAnswerViews(
      parseExtraApplicationFields(row.campaign.extraConfirmationFields),
      parseExtraApplicationAnswers(row.confirmationAnswers),
      (v) => pickLocale(locale, v),
    ),
    rawConfirmationAnswers: parseExtraApplicationAnswers(row.confirmationAnswers),
    changeSummary: summaries.get(row.id) ?? EMPTY_CHANGE_SUMMARY,
    changeHistory: row.changes.map((c) => ({
      id: c.id,
      type: c.type,
      status: c.status,
      before: (c.before as ApplicationChangeSnapshot | null) ?? undefined,
      after: (c.after as ApplicationChangeSnapshot | null) ?? undefined,
      confirmedVisitDate: c.confirmedVisitDate?.toISOString().slice(0, 10),
      reason: c.reason ?? undefined,
      rejectReason: c.rejectReason ?? undefined,
      penaltyWaived: c.penaltyWaived,
      requestedByInfluencer: c.requestedByInfluencer,
      // 이름은 싣지 않는다 — 화면에는 "관리자"로만 표시된다.
      byAdmin: c.actorId !== null,
      at: c.createdAt.toISOString(),
    })),
    // actorName·alimtalkSentAt은 싣지 않는다 — 개별 운영자 이름을 지원자에게 노출할
    // 이유가 없고(화면 라벨은 「운영팀 안내」로 고정), 발송 여부는 운영자만 볼 값이다.
    notices: row.notices.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      at: n.createdAt.toISOString(),
    })),
  };
}
