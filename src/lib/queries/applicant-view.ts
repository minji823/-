import { Prisma } from '@prisma/client';

import {
  asVerifiedSocialMap,
  parseExtraApplicationAnswers,
  parseExtraApplicationFields,
  parseReturnLinks,
  parseUsageFiles,
  paysManuscriptFee,
  reservationState,
  resolveExtraAnswerViews,
  SPOT_FILLING_STATUSES,
  toApplicantReviewView,
  visitWindowFromColumns,
  type AdminApplicationNoticeEntry,
  type ApplicantReviewView,
  type ApplicationChangeEntry,
  type ApplicationChangeSnapshot,
  type BlacklistHistoryEntry,
  type PriorParticipation,
  type VerifiedSocialMap,
} from '@/lib/domain';
import { extractNaverBlogId } from '@/lib/naver-blog';
import { prisma } from '@/lib/prisma';
import {
  RESERVATION_LARK_ENTRY_SELECT,
  toReservationLarkEntry,
} from '@/lib/reservation-lark-record';
import { RESERVATION_ENTRY_SELECT, toReservationEntry } from '@/lib/reservation-request';
import { RESERVATION_SHEET_ENTRY_SELECT, toReservationSheetEntry } from '@/lib/reservation-sheet';

import { toReturnContentView } from './return-content-view';

// Shared machinery for building ApplicantReviewViews. Used by the per-campaign
// applicants query and by the global /admin/applications detail lookup, so both
// surfaces show byte-identical applicant records.

export const APPLICANT_VIEW_INCLUDE = {
  influencer: {
    include: { influencer: { include: { blogOwnership: true } } },
  },
  returnContent: true,
  // 어드민 상세에서 재제출 여부와 지난 제출 기록을 보여준다(최신순).
  returnHistory: { orderBy: { attempt: 'desc' } },
  // campaignType·paidArticleKind는 상세 모달의 날짜 라벨·인원 표시와 요구 서류
  // 판정에 쓰인다 — 두 진입점(캠페인별 지원자, 전역 지원내역 상세)이 이 include를
  // 공유하므로 여기 한 곳만 늘리면 양쪽이 같이 따라온다.
  campaign: {
    select: {
      collectsApplicantTime: true,
      visitPeriodStartAt: true,
      visitPeriodEndAt: true,
      visitBlockedDates: true,
      campaignType: true,
      paidArticleKind: true,
      // 원고료 지급 여부(paysManuscriptFee) — 지급 완료 단계·상태 라벨·요구 서류가 걸린다.
      paidArticleFee: true,
      // 추가 답변의 라벨·순서·필수 여부는 정의가 authority다 — 답변만으론 못 그린다.
      extraApplicationFields: true,
      extraConfirmationFields: true,
      // 예약 요청 상태 판정(관리자 전용 — toReviewViews가 입점사 응답에서 뺀다).
      reservationOptOut: true,
      reservationManager: { select: { active: true } },
    },
  },
  // Lark 예약 카드 원장(최신순). 건당 몇 줄 수준이다.
  reservationMessages: { orderBy: { createdAt: 'desc' }, select: RESERVATION_ENTRY_SELECT },
  reservationSheetRow: { select: RESERVATION_SHEET_ENTRY_SELECT },
  reservationLarkRecord: { select: RESERVATION_LARK_ENTRY_SELECT },
  // 변경 이력은 사용자 행동 수만큼만 쌓여 건당 몇 줄 수준이라, 블랙리스트 이력과
  // 같이 화면에 보이는 행에 대해 함께 읽는다.
  changes: { orderBy: { createdAt: 'desc' } },
  // 특이사항 안내도 같은 이유로 함께 읽는다(건당 몇 줄). **회수된 건까지 읽는다** —
  // 어드민 화면은 무엇을 보냈다가 거두었는지를 봐야 한다.
  notices: { orderBy: { createdAt: 'desc' } },
} satisfies Prisma.ApplicationInclude;

export type ApplicantViewRow = Prisma.ApplicationGetPayload<{
  include: typeof APPLICANT_VIEW_INCLUDE;
}>;

// 원장 행 → 화면용 이력 엔트리. Json 컬럼은 저장 시 형태를 우리가 정하므로
// (recordApplicationChange) 읽을 때 그 모양으로 단언한다.
export function toChangeEntry(row: ApplicantViewRow['changes'][number]): ApplicationChangeEntry {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    before: (row.before as ApplicationChangeSnapshot | null) ?? undefined,
    after: (row.after as ApplicationChangeSnapshot | null) ?? undefined,
    confirmedVisitDate: row.confirmedVisitDate?.toISOString().slice(0, 10),
    confirmedApplicantTime: row.confirmedApplicantTime ?? undefined,
    reason: row.reason ?? undefined,
    rejectReason: row.rejectReason ?? undefined,
    adminNote: row.adminNote ?? undefined,
    penaltyWaived: row.penaltyWaived,
    mannerDelta: row.mannerDelta ?? undefined,
    requestedByInfluencer: row.requestedByInfluencer,
    actorName: row.actorName ?? undefined,
    at: row.createdAt.toISOString(),
  };
}

// 안내 원장 행 → 어드민 화면용 엔트리. deletedAt은 boolean으로 좁혀 내린다 —
// 화면은 「회수됨」 표시만 하고 시각까지 쓰지 않는다.
export function toNoticeEntry(
  row: ApplicantViewRow['notices'][number],
): AdminApplicationNoticeEntry {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    actorName: row.actorName ?? undefined,
    alimtalkSentAt: row.alimtalkSentAt?.toISOString(),
    retracted: row.deletedAt !== null,
    at: row.createdAt.toISOString(),
  };
}

// 소유권 인증(BlogOwnership)을 blog 스냅샷에 주입한다. 인증 완료 + 현재 blogUrl의
// blogId와 일치할 때만 ownershipVerified=true (블로그를 바꾼 뒤면 일치 안 함).
// 지원자명 옆 인증 뱃지가 이 플래그로만 켜지므로, 목록 DTO를 따로 만드는 쪽
// (admin-applications)도 반드시 이 주입을 거쳐야 뱃지가 살아난다.
export function withBlogOwnership(
  map: VerifiedSocialMap,
  ownership: { blogId: string; verifiedAt: Date | null } | null,
  blogUrl: string | null,
): VerifiedSocialMap {
  if (!map.blog || !ownership?.verifiedAt) return map;
  if (ownership.blogId !== extractNaverBlogId(blogUrl ?? '')) return map;
  return { ...map, blog: { ...map.blog, ownershipVerified: true } };
}

// 주어진 프로필들의 블랙리스트 등록/해제 이력을 한 번에 조회해 profile별로 묶는다.
// 호출부는 반드시 **화면에 보이는 행의 프로필 id만** 넘긴다 — 전역 목록에서
// 전체 지원자를 넘기면 IN 목록이 무한정 커진다.
export async function loadBlacklistHistory(
  profileIds: string[],
): Promise<Map<string, BlacklistHistoryEntry[]>> {
  const byProfile = new Map<string, BlacklistHistoryEntry[]>();
  if (profileIds.length === 0) return byProfile;

  const logs = await prisma.memberAuditLog.findMany({
    where: {
      profileId: { in: profileIds },
      action: { in: ['blacklist_add', 'blacklist_remove'] },
    },
    orderBy: { createdAt: 'desc' },
  });

  for (const log of logs) {
    const detail =
      log.detail && typeof log.detail === 'object' && !Array.isArray(log.detail)
        ? (log.detail as Record<string, unknown>)
        : {};
    const reasonRaw = log.action === 'blacklist_add' ? detail.reason : detail.previousReason;
    const entry: BlacklistHistoryEntry = {
      action: log.action === 'blacklist_add' ? 'add' : 'remove',
      reason: typeof reasonRaw === 'string' ? reasonRaw : null,
      at: log.createdAt.toISOString(),
      actorName: log.actorName,
    };
    const list = byProfile.get(log.profileId);
    if (list) list.push(entry);
    else byProfile.set(log.profileId, [entry]);
  }

  return byProfile;
}

// 지원건마다 **같은 지원자가 같은 캠페인에 먼저 낸 지원건**(재참여의 근거)을 모은다.
// 리턴 승인까지 끝난 뒤의 재지원은 새 행이라(reapplyMode) 같은 (캠페인, 인플루언서)에
// 행이 여럿일 수 있다. 「먼저」는 appliedAt 기준이다 — 되살린 행도 appliedAt을 새로
// 찍으므로 순서가 뒤집히지 않는다.
//
// 캠페인·인플루언서 id 집합의 곱으로 한 번에 읽고 쌍은 메모리에서 맞춘다. 행마다 OR
// 조건을 붙이면 캠페인별 지원자 화면(수백 행)에서 조건이 수백 개가 된다. 곱이라 남의
// 쌍도 조금 딸려 오지만, 호출부가 넘기는 행이 화면에 보이는 것뿐이라 작다.
//
// 결과에는 이전 참여가 있는 지원건만 들어간다 — 키가 있으면 곧 「재참여」다.
export async function loadPriorParticipations(
  rows: { id: string; campaignId: string; influencerId: string; appliedAt: Date }[],
): Promise<Map<string, PriorParticipation[]>> {
  const byApplication = new Map<string, PriorParticipation[]>();
  if (rows.length === 0) return byApplication;

  const candidates = await prisma.application.findMany({
    where: {
      campaignId: { in: [...new Set(rows.map((r) => r.campaignId))] },
      influencerId: { in: [...new Set(rows.map((r) => r.influencerId))] },
    },
    orderBy: { appliedAt: 'desc' },
    select: {
      id: true,
      campaignId: true,
      influencerId: true,
      appliedAt: true,
      visitDate: true,
      applicantTime: true,
      status: true,
      returnContent: { select: { links: true } },
    },
  });

  for (const row of rows) {
    const prior = candidates
      .filter(
        (c) =>
          c.id !== row.id &&
          c.campaignId === row.campaignId &&
          c.influencerId === row.influencerId &&
          c.appliedAt < row.appliedAt,
      )
      .map(
        (c): PriorParticipation => ({
          applicationId: c.id,
          appliedAt: c.appliedAt.toISOString(),
          visitDate: c.visitDate.toISOString().slice(0, 10),
          applicantTime: c.applicantTime ?? undefined,
          status: c.status,
          returnLinks: parseReturnLinks(c.returnContent?.links).map((l) => l.url),
        }),
      );
    if (prior.length > 0) byApplication.set(row.id, prior);
  }

  return byApplication;
}

// Lark 예약 요청 상태와 원장. 관리자 응답에만 싣는다(toReviewViews가 viewerRole로 거른다).
function reservationFields(app: ApplicantViewRow) {
  const entries = app.reservationMessages.map(toReservationEntry);
  return {
    reservation:
      reservationState({
        campaignType: app.campaign.campaignType,
        managerAssigned: Boolean(app.campaign.reservationManager?.active),
        optedOut: app.campaign.reservationOptOut,
        status: app.status,
        reviewedAt: app.reservationReviewedAt?.toISOString(),
        entriesNewestFirst: entries,
        sheet: app.reservationSheetRow
          ? toReservationSheetEntry(app.reservationSheetRow)
          : undefined,
        lark: app.reservationLarkRecord
          ? toReservationLarkEntry(app.reservationLarkRecord)
          : undefined,
      }) ?? undefined,
    reservationHistory: entries,
  };
}

// Applications whose profile has no Influencer extension are skipped — those
// shouldn't exist in normal flows (the influencer signup path always creates
// the extension), but we don't want the page to throw if some row slips through.
//
// viewerRole은 **직렬화 단계에서** admin 전용 필드를 떨어뜨리는 데 쓴다.
// 기본값을 주지 않는 이유: 새 호출부가 생기면 컴파일러가 역할 결정을 강제해야 한다 —
// 빠뜨리면 조용히 admin 뷰가 새는 쪽으로 기운다.
//
// 입점사(brand)가 받는 것은 docs/domain.md §4 권한 매트릭스와 features.md가 정한 만큼이다.
// 화면에서 감추는 것만으로는 부족하고 **응답에 실리지 않아야** 한다 — 입점사가 액션을 직접
// 호출하면 그려지지 않은 값도 그대로 읽힌다(2026-11 보안 검토). 빼는 것:
//   - 연락처(이메일·전화): 「선정 후만」(FR-B3). 정원을 차지하는 상태(SPOT_FILLING_STATUSES)일
//     때만 싣고, 선정 전·선정 후 취소/노쇼는 뺀다.
//   - 확정 정보(정의·답변·첨부 경로·재제출 사유): 「입점사에게 보이지 않는다」(features.md).
//     첨부 경로가 실리면 이용 정보 파일로 등록해 서명 URL을 받는 우회로가 된다.
//   - 변경 이력·특이사항 안내: 매트릭스상 입점사 ❌. 관리자 메모(adminNote)·처리자 이름이 실린다.
//   - 블랙리스트 여부·사유·이력: 운영팀 내부 판단(2026-11-30 결정).
//   - 관리자 메모·예약 요청: 쓰기 쪽이 requireAdmin이다.
//   - 이전 참여(재참여 표시): 입점사 화면은 요구사항에서 뺐다(2026-12-09).
// 매너 온도는 매트릭스상 입점사에게 보인다(「자사 지원자 조회 (매너 온도 포함)」).
export function toReviewViews(
  rows: ApplicantViewRow[],
  historyByProfile: Map<string, BlacklistHistoryEntry[]>,
  // loadPriorParticipations의 결과. 입점사 응답이면 무시한다.
  priorByApplication: Map<string, PriorParticipation[]>,
  viewerRole: 'admin' | 'brand',
): ApplicantReviewView[] {
  const views: ApplicantReviewView[] = [];

  const brand = viewerRole !== 'admin';

  for (const app of rows) {
    const profile = app.influencer;
    const influencerRecord = profile.influencer;
    if (!influencerRecord) {
      console.warn(
        `[applicants] skipping application ${app.id}: profile ${app.influencerId} has no influencer extension`,
      );
      continue;
    }

    views.push(
      toApplicantReviewView({
        collectsApplicantTime: app.campaign.collectsApplicantTime,
        visitWindow: visitWindowFromColumns(app.campaign),
        campaignType: app.campaign.campaignType,
        paidArticleKind: app.campaign.paidArticleKind ?? undefined,
        paysFee: paysManuscriptFee(app.campaign.campaignType, app.campaign.paidArticleFee),
        changeHistory: brand ? [] : app.changes.map(toChangeEntry),
        notices: brand ? [] : app.notices.map(toNoticeEntry),
        // 관리자 전용 필드(views.ts의 ApplicantReviewView.adminMemo 규약). 쓰기 쪽
        // (application-memo.ts)이 requireAdmin으로 막는 것과 같은 기준을 읽기 쪽에도 세운다.
        adminMemo: brand ? undefined : (app.adminMemo ?? undefined),
        // 예약 요청도 같은 기준이다 — 예약 담당자·특이사항은 운영팀 내부 기록이고,
        // 쓰기 쪽(reservation-requests.ts)도 requireAdmin이다.
        ...(brand ? {} : reservationFields(app)),
        priorParticipations: brand ? undefined : priorByApplication.get(app.id),
        application: {
          id: app.id,
          campaignId: app.campaignId,
          influencerId: app.influencerId,
          visitDate: app.visitDate.toISOString().slice(0, 10),
          applicantTime: app.applicantTime ?? undefined,
          numAdults: app.numAdults,
          numChildren: app.numChildren,
          appliedAt: app.appliedAt.toISOString(),
          status: app.status,
          confirmedByAdmin: app.confirmedByAdmin,
          confirmedAt: app.confirmedAt?.toISOString(),
          confirmationReviewStatus: app.confirmationReviewStatus ?? undefined,
          confirmationReviewNote: brand ? undefined : (app.confirmationReviewNote ?? undefined),
          confirmationAnswersAt: app.confirmationAnswersAt?.toISOString(),
          contentDueAt: app.contentDueAt?.toISOString(),
          contentAssetUrls: app.contentAssetUrls,
          // 전달한 이용권·안내 문구. 인플루언서 뷰와 **같은 값**을 싣는다 — 보낸 쪽과
          // 받는 쪽이 다른 것을 보면 "보냈는데 못 받았다"를 확인할 방법이 없다.
          usageFiles: parseUsageFiles(app.usageFiles),
          usageNote: app.usageNote ?? undefined,
          usageInfoUpdatedAt: app.usageInfoUpdatedAt?.toISOString(),
        },
        // 정의 순서대로, 미응답 포함. 어드민 화면은 한국어 전용이라 ko로 해석한다.
        // 입점사에게는 통째로 비운다(위 머리말).
        confirmationFields: brand
          ? []
          : parseExtraApplicationFields(app.campaign.extraConfirmationFields),
        rawConfirmationAnswers: brand ? [] : parseExtraApplicationAnswers(app.confirmationAnswers),
        confirmationAnswers: brand
          ? []
          : resolveExtraAnswerViews(
              parseExtraApplicationFields(app.campaign.extraConfirmationFields),
              parseExtraApplicationAnswers(app.confirmationAnswers),
              // 어드민 화면은 한국어 전용.
              (v) => v.ko,
            ),
        extraAnswers: resolveExtraAnswerViews(
          parseExtraApplicationFields(app.campaign.extraApplicationFields),
          parseExtraApplicationAnswers(app.extraAnswers),
          (v) => v.ko,
        ),
        influencer: {
          id: profile.id,
          name: profile.name,
          // 입점사에게는 선정 후에만(위 머리말). 빈 문자열은 "보여줄 연락처 없음"이다.
          email: brand && !SPOT_FILLING_STATUSES.includes(app.status) ? '' : profile.email,
          phone: brand && !SPOT_FILLING_STATUSES.includes(app.status) ? '' : (profile.phone ?? ''),
          // 표시 URL·지표는 회원 프로필(「내 정보」)의 현재 값이다. 신청 건마다 따로
          // 두던 스냅샷(Application.blogUrl 등)은 더 읽지 않는다 — 운영은 "지금 이
          // 사람의 채널"을 보고 판단하고, 지표는 크론이 매일 갱신한다.
          blogUrl: influencerRecord.blogUrl ?? undefined,
          instagramUrl: influencerRecord.instagramUrl ?? undefined,
          youtubeUrl: influencerRecord.youtubeUrl ?? undefined,
          stats: {
            blogVisitors: influencerRecord.blogVisitors ?? undefined,
            blogIndex: influencerRecord.blogIndex ?? undefined,
            instagramFollowers: influencerRecord.instagramFollowers ?? undefined,
            avgViews: influencerRecord.avgViews ?? undefined,
          },
          // 소유권 뱃지: 프로필 blogUrl이 소유권 인증된 blogId와 일치할 때만.
          verifiedSocials: withBlogOwnership(
            asVerifiedSocialMap(influencerRecord.verifiedSocials),
            influencerRecord.blogOwnership,
            influencerRecord.blogUrl,
          ),
        },
        mannerScore: {
          influencerId: profile.id,
          score: influencerRecord.mannerScore,
        },
        // 블랙리스트 등록 시에만 전달(사유 포함). Prisma는 슈퍼유저라 RLS로 REVOKE된
        // blacklist 컬럼도 읽는다.
        // 입점사에게는 싣지 않는다(위 머리말).
        blacklist:
          !brand && profile.blacklistedAt ? { reason: profile.blacklistReason } : undefined,
        blacklistHistory: brand ? undefined : historyByProfile.get(profile.id),
        returnContent: toReturnContentView(app.returnContent, app.returnHistory),
      }),
    );
  }

  return views;
}
