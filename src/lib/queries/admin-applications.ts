import type { Prisma } from '@prisma/client';

import {
  kstDayStart,
  kstNextDayStart,
  kstToday,
  totalPagesFor,
  utcDay,
} from '@/lib/admin-list-params';
import {
  APPLICATION_STATUSES,
  asVerifiedSocialMap,
  campaignPaysFee,
  formatElapsedKo,
  parseReturnLinks,
  reservationState,
  visitWindowFromColumns,
  type ApplicationChangeSnapshot,
  type ApplicationStatus,
  type CampaignType,
  type City,
  type ConfirmationReviewStatus,
  type PaidArticleKind,
  type ReservationState,
  type ReturnContentStatus,
  type Theme,
  type VerifiedSocialMap,
  type VisitWindow,
} from '@/lib/domain';
import { daysUntil } from '@/lib/kst';
import { normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';
import {
  RESERVATION_LARK_ENTRY_SELECT,
  toReservationLarkEntry,
} from '@/lib/reservation-lark-record';
import { RESERVATION_ENTRY_SELECT, toReservationEntry } from '@/lib/reservation-request';
import { RESERVATION_SHEET_ENTRY_SELECT, toReservationSheetEntry } from '@/lib/reservation-sheet';

import { loadPriorParticipations, withBlogOwnership } from './applicant-view';
import { buildApplicationOrderBy, type ApplicationSort } from './application-sort';

// Backing query for /admin/applications — the cross-campaign applicant list.
//
// The row DTO is deliberately narrower than ApplicantReviewView: 연락처,
// 블랙리스트 사유·이력, 검수 메모 are dialog-only, so they're fetched on demand
// (getApplicationReviewDetailAction) rather than shipped for every visible row.
// blacklistHistory in particular is unbounded per profile.

export type DateField = 'applied' | 'visit';

export interface AdminApplicationFilters {
  // 지원자명 · 이메일 · 연락처. Never logged — it can carry PII.
  q?: string;
  campaignId?: string;
  status?: ApplicationStatus;
  campaignType?: CampaignType;
  city?: City;
  theme?: Theme;
  dateField: DateField;
  // YYYY-MM-DD, both ends inclusive.
  from?: string;
  to?: string;
  // 'pending'이면 승인 대기 중인 일정 변경 요청이 달린 건만 남긴다. 상태 탭과는
  // 독립이다 — 요청은 진행 상태를 바꾸지 않고 옆에 붙기 때문이다.
  changeRequest?: 'pending';
  // 'post_confirm'이면 확정 이후 본인 취소 건만 남긴다. 상태 탭 `취소`와 **중복이
  // 아니다** — 그 탭에는 검토 전 취소·관리자 취소·업체 사정 취소가 함께 담기고,
  // 운영자가 찾는 것은 그중 하나다. 이 필터는 ack 여부를 보지 않는다(🔔에서 치운
  // 건도 보인다) — 거기서 치운 일을 다시 찾을 곳이 여기라서다.
  confirmedCancel?: 'post_confirm';
  // 리턴 마감이 지났는데 아직 안 낸 건. **상태 탭으로 표현할 수 없다** — `리턴 대기`
  // 탭은 기한 안에 있는 정상 건까지 전부 준다. 지금까지는 목록에 「기한 경과」
  // 뱃지로만 떠서 늦은 건만 모으려면 눈으로 훑어야 했다.
  returnOverdue?: boolean;
  // 인플루언서가 낸 확정 정보를 **내가 검토해야 하는** 건. 상태 탭 `확정정보 검토중`은
  // 재제출을 요청해 둔 건(상대 응답 대기)까지 함께 담아, 상태만으로는 내 일과 남의
  // 일이 갈리지 않는다 — 하위 상태가 `submitted`인 것만 남긴다.
  confirmationReview?: 'pending';
  // 검수를 기다리는 리턴 콘텐츠. **상태 탭 `리턴 검수중`과 같은 집합이다** — 이건
  // 알고 넣었다(2026-09-18, 사용자 결정). 「확인 필요」 그룹은 운영자가 손대야 하는
  // 일을 한자리에 모으는 곳이라, 거기 리턴만 빠져 있으면 매번 상태 탭으로 건너가야
  // 한다. 조건이 겹치는 비용보다 한자리에 모이는 편익이 크다는 판단이다.
  returnReview?: boolean;
  // 「이용 예정만 보기」 — 이용일이 오늘(KST) 이후인 건만. 기간 필터와 독립인
  // AND 조건이라, 과거 기간을 함께 걸면 결과가 비는 게 정상이다.
  upcomingOnly?: boolean;
  sort: ApplicationSort;
}

// 승인 대기 중인 일정 변경 요청 한 건. 목록 행 표시와 검토 창이 함께 쓴다.
export interface PendingChangeRequest {
  id: string;
  requestedVisitDate: string;
  requestedApplicantTime?: string;
  reason: string | null;
  requestedAt: string;
  // 관리자가 검토 창을 연 적이 있는지 — 헤더 알림 뱃지의 "확인 안 한 요청" 기준.
  reviewed: boolean;
}

export interface AdminApplicationRow {
  applicationId: string;
  status: ApplicationStatus;
  appliedAt: string;
  visitDate: string;
  applicantTime?: string;
  numAdults: number;
  numChildren: number;
  confirmedByAdmin: boolean;
  // 재제출을 요청해 둔 건을 목록에서 갈라 보여준다 — 상태는 계속 `확정정보 검토중`이라
  // 상태 뱃지만으로는 검토 대기 건과 구분되지 않는다.
  confirmationReviewStatus?: ConfirmationReviewStatus;
  // 리턴 마감 instant(ISO). 목록 상태 칼럼이 기한 경과 리턴 대기 건에 「기한 경과」를
  // 덧붙이는 데 쓴다 — 상세를 열지 않고도 늦은 건을 골라낼 수 있어야 한다.
  contentDueAt?: string;
  // 목록 셀은 첫 링크로 링크를 걸고 개수를 붙인다 — 전체 링크를 끌고 올 이유가 없다.
  returnContent: { links: { url: string }[]; status: ReturnContentStatus } | null;
  influencer: {
    id: string;
    name: string;
    email: string;
    // null when the profile has no Influencer extension (shouldn't happen in
    // normal flows) — the cell renders a dash rather than dropping the row.
    mannerScore: number | null;
    verifiedSocials: VerifiedSocialMap;
  };
  // 사유·이력은 상세 모달에서 조회한다.
  blacklisted: boolean;
  // 같은 캠페인에 먼저 참여한 적이 있는 지원건(「재참여」 표시). 이전 참여 내역은
  // 상세 모달에서 조회한다.
  rejoin: boolean;
  campaign: {
    id: string;
    title: string;
    campaignType: CampaignType;
    // 유형 뱃지가 `원고료, 상단` / `원고료, 일반`으로 갈린다 (campaignTypeAdminLabel).
    paidArticleKind: PaidArticleKind | null;
    // 원고료 지급 여부(paysManuscriptFee) — 상태 라벨(제출 완료)과 지급 완료 처리
    // 버튼이 여기에 걸린다. 원고료 지급 체험단·PRO도 참이다.
    paysFee: boolean;
    city: City;
    theme: Theme;
    // 검토 창이 이용 시간 입력을 띄울지 판단한다.
    collectsApplicantTime: boolean;
    // 검토 창의 달력이 기간을 걸고 불가일을 알린다(관리자는 불가일도 선택 가능).
    visitWindow: VisitWindow;
  };
  pendingChangeRequest: PendingChangeRequest | null;
  // 예약 요청 상태(Lark 카드·예약 현황 시트). 대상이 아닌 건(기자단·이벤트, 아직 참여
  // 확정 전)은 null. 이 목록은 관리자 전용 화면에서만 쓰인다.
  reservation: ReservationState | null;
}

export interface AdminApplicationsPage {
  rows: AdminApplicationRow[];
  total: number;
  // status 필터를 뺀 동일 조건 기준 — 상태 탭/통계 카드가 "이 조건에서 각 상태가
  // 몇 건인지"를 보여주려면 자기 자신은 빼고 세어야 한다.
  statusCounts: Record<ApplicationStatus, number>;
  // 「모아보기」 칩 5종의 건수. 전부 **모아보기 조건을 빼고** 센다 — 칩은 하나만
  // 켜지므로 각 숫자는 "그 칩을 누르면 나올 건수"여야 한다(자기 것만 빼고 세면
  // 다른 칩이 켜져 있는 동안 교집합이 찍힌다). 검색어·캠페인·기간은 칩을 눌러도
  // 풀리지 않으므로 그대로 반영한다.
  pendingChangeCount: number;
  // 🔔에서 치운 건도 포함한다 — 칩은 사실 전부를 센다.
  confirmedCancelCount: number;
  returnOverdueCount: number;
  confirmationReviewCount: number;
  // statusCounts.under_review와 같은 값이 된다 — 조건이 상태 탭과 같아서다.
  returnReviewCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// 승인 대기 중인 일정 변경 요청. 목록 select와 필터 where가 같은 조건을 써야
// "요청 있음"으로 걸러진 행에 요청이 반드시 담긴다.
const PENDING_CHANGE_WHERE = {
  type: 'schedule_change_request',
  status: 'pending',
} satisfies Prisma.ApplicationChangeWhereInput;

// 헤더 알림에 띄울 요청. **status를 보지 않는다** — 승인·거절한 건도 관리자가
// 「확인완료」를 누를 때까지 목록에 남는다(2026-09-18).
//
// 네 종류가 모두 같은 규칙을 쓴다: **알림을 지우는 수단은 「확인완료」 하나뿐이다.**
// 확정 이후 취소는 종료 상태라 도메인 상태가 더 바뀌지 않아 애초에 ack 말고는
// 치울 방법이 없는데, 다른 종류만 처리하면 저절로 사라지면 운영자가 종류마다
// 다른 규칙을 외워야 한다. 목록을 믿고 쓰려면 **아무것도 내 손 없이 사라지지
// 않아야** 한다.
//
// 캠페인 삭제는 예외로 둔다 — 그건 "처리됐다"가 아니라 대상 자체가 사라진 것이다.
export const NOTIFIABLE_CHANGE_WHERE = {
  type: 'schedule_change_request',
  ackedAt: null,
  application: { is: { campaign: { is: { deletedAt: null } } } },
} satisfies Prisma.ApplicationChangeWhereInput;

// 「확정 이후 본인 취소」 한 건을 가리키는 원장 조건. **헤더 알림과 목록 필터가
// 이 상수를 공유한다** — PENDING_CHANGE_WHERE가 세운 규약 그대로다.
//
// actorId: null — 본인 행위의 표시다(ApplicationChange 주석: "인플루언서 본인
// 행위는 전부 null이라, null 여부가 곧 본인이 한 일의 표시"). 관리자의 「불이익
// 없이 취소」는 같은 type이지만 actor가 찍혀 빠진다 — 자기가 방금 한 일을 자기에게
// 알릴 이유가 없다. 관리자 직접 취소는 아예 다른 type(admin_cancel)이다.
const SELF_CANCEL_WHERE = {
  type: 'participation_cancel',
  status: 'approved',
  actorId: null,
} satisfies Prisma.ApplicationChangeWhereInput;

// 「확정 이후 취소」로 걸러진 지원건. **판정은 상태 이름이 아니라 confirmedAt이다.**
// 기자단은 참여 확정 즉시 awaiting_return이 되어 `confirmed`에 머물지 않으므로
// (application-confirm.ts), 상태를 열거하면 흐름이 갈리고 새 상태가 생길 때 조용히
// 빠진다. confirmedAt은 자가 확정·관리자 대행 확정이 공유하는 단일 관문이 찍고,
// 취소·철회가 건드리지 않아 취소 뒤에도 남는다 — inferPreCancelStatus가 "확정
// 흔적"을 읽는 기준과 같은 값이다.
//
// status: 'cancelled'는 "처리됐다"가 아니라 **이 항목의 정체**다 — 취소가 철회되면
// 그 사건 자체가 없던 일이 된다. 철회 액션이 그 기록에 확인 도장도 함께 찍으므로
// (ackSelfCancelRecords) ack 규칙에도 어긋나지 않는다.
export const CONFIRMED_SELF_CANCEL_WHERE = {
  status: 'cancelled',
  confirmedAt: { not: null },
  campaign: { is: { deletedAt: null } },
  changes: { some: SELF_CANCEL_WHERE },
} satisfies Prisma.ApplicationWhereInput;

// 리턴 마감이 지났는데 아직 제출하지 않은 건. 제출 폼은 마감 뒤에도 열려 있으므로
// (2026-08-24 결정) `awaiting_return`에 머문 채 기한만 지난다 — 화면의 「기한 경과」
// 뱃지와 같은 판정(isReturnDeadlinePassed)이고, 여기서는 SQL로 같은 비교를 한다.
//
// now를 인자로 받지 않고 호출 시각을 쓰는 이유: 이 조건은 조회할 때마다 다시
// 계산되어야 한다. 상수로 굳히면 서버가 살아 있는 동안 기준 시각이 고정된다.
function returnOverdueWhere(): Prisma.ApplicationWhereInput {
  return { status: 'awaiting_return', contentDueAt: { lt: new Date() } };
}

// 확정 정보를 내고 **관리자 검토를 기다리는** 건. 재제출을 요청해 둔 건은
// `rejected`로 남아 여기 걸리지 않는다 — 그쪽은 인플루언서가 고쳐 낼 차례라
// 「확인 필요」가 아니다(고쳐 내면 saveConfirmationAnswers가 submitted로 되돌린다).
const CONFIRMATION_REVIEW_PENDING_WHERE = {
  status: 'confirmation_review',
  confirmationReviewStatus: 'submitted',
} satisfies Prisma.ApplicationWhereInput;

// 위 조건 + 아직 확인하지 않은 것.
const NOTIFIABLE_CANCEL_WHERE = {
  ...CONFIRMED_SELF_CANCEL_WHERE,
  changes: { some: { ...SELF_CANCEL_WHERE, ackedAt: null } },
} satisfies Prisma.ApplicationWhereInput;

const LIST_SELECT = {
  id: true,
  status: true,
  appliedAt: true,
  visitDate: true,
  applicantTime: true,
  numAdults: true,
  numChildren: true,
  confirmedByAdmin: true,
  confirmationReviewStatus: true,
  contentDueAt: true,
  reservationReviewedAt: true,
  // 예약 요청 원장 — 행의 [검수 완료]·발송 상태·[다시 보내기]가 여기서 나온다. 건당
  // 몇 줄 수준이라 전부 읽는다(판정이 취소 카드 이전의 요청까지 거슬러 본다).
  reservationMessages: { orderBy: { createdAt: 'desc' }, select: RESERVATION_ENTRY_SELECT },
  // 예약 현황 시트 줄 — 다시 검수 판정과 「예약 완료」 표시가 여기서 나온다.
  reservationSheetRow: { select: RESERVATION_SHEET_ENTRY_SELECT },
  // 예약 담당자용 Lark Base 레코드 — 기록 실패 배지.
  reservationLarkRecord: { select: RESERVATION_LARK_ENTRY_SELECT },
  influencer: {
    select: {
      id: true,
      name: true,
      email: true,
      blacklistedAt: true,
      influencer: {
        select: {
          mannerScore: true,
          // 소셜은 회원 프로필의 현재 값(신청 건 스냅샷은 더 읽지 않는다).
          blogUrl: true,
          verifiedSocials: true,
          blogOwnership: { select: { blogId: true, verifiedAt: true } },
        },
      },
    },
  },
  returnContent: { select: { links: true, status: true } },
  campaign: {
    select: {
      id: true,
      titleKo: true,
      campaignType: true,
      paidArticleKind: true,
      paidArticleFee: true,
      city: true,
      theme: true,
      collectsApplicantTime: true,
      visitPeriodStartAt: true,
      visitPeriodEndAt: true,
      visitBlockedDates: true,
      reservationOptOut: true,
      reservationManager: { select: { active: true } },
    },
  },
  // 대기 중인 요청은 한 건만 존재한다(requestScheduleChangeAction이 중복을 막는다).
  changes: {
    where: PENDING_CHANGE_WHERE,
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { id: true, after: true, reason: true, reviewedAt: true, createdAt: true },
  },
} satisfies Prisma.ApplicationSelect;

function dateRange(f: AdminApplicationFilters): Prisma.ApplicationWhereInput {
  if (!f.from && !f.to) return {};

  if (f.dateField === 'visit') {
    // visitDate is a Postgres DATE, which round-trips as UTC midnight — no KST
    // offset here or every comparison shifts by a day.
    const range: Prisma.DateTimeFilter = {};
    if (f.from) range.gte = utcDay(f.from);
    if (f.to) range.lte = utcDay(f.to);
    return { visitDate: range };
  }

  // appliedAt is a timestamptz but the operator means Korean calendar days, so
  // the upper bound is the *next* day's start with lt — lte on the day itself
  // would drop everything after 00:00 KST.
  const range: Prisma.DateTimeFilter = {};
  if (f.from) range.gte = kstDayStart(f.from);
  if (f.to) range.lt = kstNextDayStart(f.to);
  return { appliedAt: range };
}

function applicantSearch(q: string): Prisma.ApplicationWhereInput {
  const digits = normalizePhone(q);
  return {
    influencer: {
      is: {
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          // 탈퇴 회원은 email/phone이 tombstone되고 원본이 deleted* 컬럼에 남는다.
          // 어드민 화면은 원본을 보여주므로 검색도 그쪽을 함께 봐야 한다.
          { deletedEmail: { contains: q, mode: 'insensitive' } },
          // 숫자가 3자 미만이면 전화번호 절을 넣지 않는다 — 이름 검색어는
          // normalizePhone이 빈 문자열을 뱉고, contains '' 는 전 행에 매칭된다.
          ...(digits.length >= 3
            ? [{ phone: { contains: digits } }, { deletedPhone: { contains: digits } }]
            : []),
        ],
      },
    },
  };
}

// status를 뺀 조건 — statusCounts 집계에 쓴다.
function buildWhereWithoutStatus(f: AdminApplicationFilters): Prisma.ApplicationWhereInput {
  const campaign: Prisma.CampaignWhereInput = { deletedAt: null };
  if (f.campaignType) campaign.campaignType = f.campaignType;
  if (f.city) campaign.city = f.city;
  if (f.theme) campaign.theme = f.theme;
  if (f.campaignId) campaign.id = f.campaignId;

  const and: Prisma.ApplicationWhereInput[] = [{ campaign: { is: campaign } }, dateRange(f)];
  // visitDate는 Postgres DATE라 UTC 자정으로 비교한다(dateRange의 visit 분기와 동일).
  if (f.upcomingOnly) and.push({ visitDate: { gte: utcDay(kstToday()) } });
  if (f.q) and.push(applicantSearch(f.q));
  if (f.changeRequest === 'pending') and.push({ changes: { some: PENDING_CHANGE_WHERE } });
  // 확인완료 여부를 보지 않는 것이 의도다 — 🔔에서 치운 건을 다시 찾을 곳이
  // 여기라서, ack이 곧 영구 소실이 되지 않게 하는 안전망이다.
  if (f.confirmedCancel === 'post_confirm') and.push(CONFIRMED_SELF_CANCEL_WHERE);
  if (f.returnOverdue) and.push(returnOverdueWhere());
  if (f.confirmationReview === 'pending') and.push(CONFIRMATION_REVIEW_PENDING_WHERE);
  if (f.returnReview) and.push({ status: 'under_review' });

  return { AND: and };
}

function emptyStatusCounts(): Record<ApplicationStatus, number> {
  return Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0])) as Record<
    ApplicationStatus,
    number
  >;
}

export async function getAdminApplications(
  filters: AdminApplicationFilters,
  pagination: { page: number; pageSize: number },
): Promise<AdminApplicationsPage> {
  const whereWithoutStatus = buildWhereWithoutStatus(filters);
  const where: Prisma.ApplicationWhereInput = filters.status
    ? { AND: [whereWithoutStatus, { status: filters.status }] }
    : whereWithoutStatus;

  // 「모아보기」 칩의 건수는 **모아보기 조건을 전부 뺀 자리**에서 센다.
  //
  // 칩은 한 번에 하나만 켜지므로(FOCUS_FILTERS), 어떤 칩을 누르면 켜져 있던 칩은
  // 해제된다 — 즉 각 숫자는 "지금 조건 + 저 칩"이 아니라 **"저 칩을 누르면 나올
  // 건수"**여야 한다. 자기 것만 빼고 세면 다른 칩이 켜져 있는 동안 교집합이 찍혀,
  // 대개 0으로 보이다가 누르는 순간 숫자가 달라진다.
  //
  // 검색어·캠페인·기간 같은 나머지 조건은 그대로 남긴다. 그쪽은 칩을 눌러도
  // 풀리지 않으므로 숫자에 반영되는 것이 맞다.
  const whereForFocusCounts = buildWhereWithoutStatus({
    ...filters,
    changeRequest: undefined,
    confirmedCancel: undefined,
    returnOverdue: undefined,
    confirmationReview: undefined,
    returnReview: undefined,
  });

  const [
    total,
    grouped,
    pendingChangeCount,
    confirmedCancelCount,
    returnOverdueCount,
    confirmationReviewCount,
    returnReviewCount,
  ] = await Promise.all([
    prisma.application.count({ where }),
    prisma.application.groupBy({
      by: ['status'],
      where: whereWithoutStatus,
      _count: { _all: true },
    }),
    prisma.application.count({
      where: { AND: [whereForFocusCounts, { changes: { some: PENDING_CHANGE_WHERE } }] },
    }),
    prisma.application.count({
      where: { AND: [whereForFocusCounts, CONFIRMED_SELF_CANCEL_WHERE] },
    }),
    prisma.application.count({
      where: { AND: [whereForFocusCounts, returnOverdueWhere()] },
    }),
    prisma.application.count({
      where: { AND: [whereForFocusCounts, CONFIRMATION_REVIEW_PENDING_WHERE] },
    }),
    prisma.application.count({
      where: { AND: [whereForFocusCounts, { status: 'under_review' }] },
    }),
  ]);

  const statusCounts = emptyStatusCounts();
  for (const g of grouped) statusCounts[g.status] = g._count._all;

  // Clamp before the page query so a hand-typed ?page=99 doesn't cost a
  // round-trip that returns nothing.
  const totalPages = totalPagesFor(total, pagination.pageSize);
  const page = Math.min(Math.max(1, pagination.page), totalPages);

  const rows = await prisma.application.findMany({
    where,
    orderBy: buildApplicationOrderBy(filters.sort),
    skip: (page - 1) * pagination.pageSize,
    take: pagination.pageSize,
    select: LIST_SELECT,
  });

  return {
    rows: await toListRows(rows),
    total,
    statusCounts,
    pendingChangeCount,
    confirmedCancelCount,
    returnOverdueCount,
    confirmationReviewCount,
    returnReviewCount,
    page,
    pageSize: pagination.pageSize,
    totalPages,
  };
}

type ListRow = Prisma.ApplicationGetPayload<{ select: typeof LIST_SELECT }>;

// 재참여 판정은 행 하나로 끝나지 않아(같은 쌍의 앞선 행을 봐야 한다) 화면에 보이는
// 행을 모아 한 번에 읽는다 — 상세 모달과 같은 loadPriorParticipations를 쓴다.
async function toListRows(rows: ListRow[]): Promise<AdminApplicationRow[]> {
  const prior = await loadPriorParticipations(
    rows.map((r) => ({
      id: r.id,
      campaignId: r.campaign.id,
      influencerId: r.influencer.id,
      appliedAt: r.appliedAt,
    })),
  );
  return rows.map((r) => toListRow(r, prior.has(r.id)));
}

function toListRow(app: ListRow, rejoin: boolean): AdminApplicationRow {
  return {
    applicationId: app.id,
    status: app.status,
    appliedAt: app.appliedAt.toISOString().slice(0, 10),
    visitDate: app.visitDate.toISOString().slice(0, 10),
    applicantTime: app.applicantTime ?? undefined,
    numAdults: app.numAdults,
    numChildren: app.numChildren,
    confirmedByAdmin: app.confirmedByAdmin,
    confirmationReviewStatus: app.confirmationReviewStatus ?? undefined,
    contentDueAt: app.contentDueAt?.toISOString(),
    returnContent: app.returnContent
      ? {
          links: parseReturnLinks(app.returnContent.links).map((l) => ({ url: l.url })),
          status: app.returnContent.status,
        }
      : null,
    influencer: {
      id: app.influencer.id,
      name: app.influencer.name,
      email: app.influencer.email,
      mannerScore: app.influencer.influencer?.mannerScore ?? null,
      // 이름 옆 인증 뱃지는 ownershipVerified로만 켜지므로 주입을 거친다.
      verifiedSocials: withBlogOwnership(
        asVerifiedSocialMap(app.influencer.influencer?.verifiedSocials),
        app.influencer.influencer?.blogOwnership ?? null,
        app.influencer.influencer?.blogUrl ?? null,
      ),
    },
    blacklisted: app.influencer.blacklistedAt !== null,
    rejoin,
    campaign: {
      id: app.campaign.id,
      title: app.campaign.titleKo,
      campaignType: app.campaign.campaignType,
      paidArticleKind: app.campaign.paidArticleKind,
      paysFee: campaignPaysFee(app.campaign),
      city: app.campaign.city,
      theme: app.campaign.theme,
      collectsApplicantTime: app.campaign.collectsApplicantTime,
      visitWindow: visitWindowFromColumns(app.campaign),
    },
    pendingChangeRequest: toPendingChangeRequest(app.changes[0]),
    reservation: reservationState({
      campaignType: app.campaign.campaignType,
      managerAssigned: Boolean(app.campaign.reservationManager?.active),
      optedOut: app.campaign.reservationOptOut,
      status: app.status,
      reviewedAt: app.reservationReviewedAt?.toISOString(),
      entriesNewestFirst: app.reservationMessages.map(toReservationEntry),
      sheet: app.reservationSheetRow ? toReservationSheetEntry(app.reservationSheetRow) : undefined,
      lark: app.reservationLarkRecord
        ? toReservationLarkEntry(app.reservationLarkRecord)
        : undefined,
    }),
  };
}

function toPendingChangeRequest(
  row: ListRow['changes'][number] | undefined,
): PendingChangeRequest | null {
  if (!row) return null;
  // after는 요청 접수 시 { visitDate, applicantTime } 로만 채워진다.
  const after = row.after as { visitDate?: string; applicantTime?: string | null } | null;
  return {
    id: row.id,
    requestedVisitDate: after?.visitDate ?? '',
    requestedApplicantTime: after?.applicantTime ?? undefined,
    reason: row.reason,
    requestedAt: row.createdAt.toISOString(),
    reviewed: row.reviewedAt !== null,
  };
}

export interface CampaignOption {
  id: string;
  title: string;
  campaignType: CampaignType;
  city: City;
}

// 캠페인 필터 콤보박스용 옵션. id + 제목 + 분류만 — 수백 건이어도 20KB 안쪽이다.
// 수천 건을 넘어가면 서버 검색 콤보박스로 바꿔야 한다.
export async function getCampaignFilterOptions(): Promise<CampaignOption[]> {
  const rows = await prisma.campaign.findMany({
    where: { deletedAt: null },
    orderBy: [{ createdAt: 'desc' }],
    select: { id: true, titleKo: true, campaignType: true, city: true },
  });
  return rows.map((c) => ({
    id: c.id,
    title: c.titleKo,
    campaignType: c.campaignType,
    city: c.city,
  }));
}

// 대시보드 "최근 지원내역" 미리보기 — 검토 대기(pending) 우선, 그다음 최신순.
// Prisma로 "특정 값 우선"을 한 번에 표현할 수 없고, orderBy status asc 로
// 대신하면 pending 뒤의 순서까지 enum 선언 순서로 묶여 "최신순"이 깨진다.
// 두 쿼리로 나누면 각각 (status, applied_at desc) 인덱스를 그대로 탄다.
export async function getRecentApplications(take: number): Promise<AdminApplicationRow[]> {
  const base = { campaign: { is: { deletedAt: null } } } satisfies Prisma.ApplicationWhereInput;

  const pendingRows = await prisma.application.findMany({
    where: { AND: [base, { status: 'pending' }] },
    orderBy: [{ appliedAt: 'desc' }],
    take,
    select: LIST_SELECT,
  });

  const remaining = take - pendingRows.length;
  const fillRows =
    remaining > 0
      ? await prisma.application.findMany({
          where: { AND: [base, { status: { not: 'pending' } }] },
          orderBy: [{ appliedAt: 'desc' }],
          take: remaining,
          select: LIST_SELECT,
        })
      : [];

  return toListRows([...pendingRows, ...fillRows]);
}

// 헤더 🔔 는 종류를 나누지 않고 **한 줄기로 전부 보여준다**(2026-09-18). 확인완료가
// 유일한 퇴장 수단이 된 뒤로는 "8건만 보여주고 나머지는 목록에서"가 말이 안 된다 —
// 치워야 할 것을 다 보여주지 않으면 치울 수가 없다.
//
// 그래도 상한을 완전히 없애지는 않는다. 이 쿼리는 **어드민 전 페이지에서 매 요청**
// 돌고, 확인완료를 한동안 안 누르면 행이 계속 쌓인다. 여기 걸릴 만큼 밀렸다면
// 팝오버에서 하나씩 누를 일이 아니라 목록에서 처리할 일이다(하단 링크).
export const NOTIFICATION_LIMIT = 200;

// 팝오버 한 줄. 클릭하면 그 자리에서 검토 창이 열리므로 ChangeRequestTarget 을
// 만들 수 있는 값이 전부 들어 있다 — 목록 페이지를 거치지 않는다.
export interface ChangeRequestNotification {
  changeId: string;
  applicationId: string;
  applicantName: string;
  campaignTitle: string;
  collectsApplicantTime: boolean;
  visitWindow: VisitWindow;
  // 검토 창이 협의 날짜의 참여 확정 기한 경과를 경고하는 데 쓴다(ConfirmDeadlineWarning).
  applicationStatus: ApplicationStatus;
  campaignType: CampaignType;
  currentVisitDate: string;
  currentApplicantTime?: string;
  requestedVisitDate: string;
  requestedApplicantTime?: string;
  reason: string | null;
  requestedAt: string;
  reviewed: boolean;
  // 아직 승인·거절되지 않은 요청. false면 **처리는 끝났고 치우기만 남은 줄**이라,
  // 화면이 검토 창을 열지 않고 결과 뱃지를 붙인다.
  open: boolean;
  // 처리 결과 라벨(`승인됨`·`거절됨`·`무효`). open이면 비어 있다.
  outcome: string | null;
  // 네 종류를 한 줄기로 섞어 정렬하는 공통 키(ISO). 이 종류는 요청 접수 시각이다.
  notifiedAt: string;
  // 서버에서 만든 "2시간 전". 클라이언트에서 계산하면 SSR 결과와 어긋나 하이드
  // 레이션 경고가 난다.
  elapsed: string;
}

export interface ChangeRequestNotifications {
  // 아직 승인·거절하지 않은 요청 — 뱃지의 빨간 숫자에 들어간다.
  open: number;
  // 처리는 끝났고 「확인완료」만 남은 요청 — 숫자 없이 점으로 알린다.
  awaitingAck: number;
  items: ChangeRequestNotification[];
}

const CHANGE_STATUS_LABEL: Record<string, string> = {
  approved: '승인됨',
  rejected: '거절됨',
  voided: '무효',
};

// 헤더 알림용. **미처리 요청이 먼저**, 그 안에서는 오래된 순 — 오래 방치된 건이
// 위로 올라와야 한다(최신순이면 밀린 요청이 아래로 가라앉는다).
//
// status enum의 선언 순서가 `pending`부터라 asc 정렬이 곧 "미처리 먼저"다.
// 예전에는 reviewedAt(검토 창을 연 시각)으로 갈랐지만, 이제 목록에서의 퇴장은
// 「확인완료」가 정하므로 열람 여부는 정렬 축이 될 이유가 없다.
export async function getChangeRequestNotifications(
  now: Date = new Date(),
): Promise<ChangeRequestNotifications> {
  const where = NOTIFIABLE_CHANGE_WHERE;

  const [rows, open, awaitingAck] = await Promise.all([
    prisma.applicationChange.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      take: NOTIFICATION_LIMIT,
      select: {
        id: true,
        status: true,
        after: true,
        reason: true,
        reviewedAt: true,
        createdAt: true,
        application: {
          select: {
            id: true,
            status: true,
            visitDate: true,
            applicantTime: true,
            influencer: { select: { name: true } },
            campaign: {
              select: {
                titleKo: true,
                campaignType: true,
                collectsApplicantTime: true,
                visitPeriodStartAt: true,
                visitPeriodEndAt: true,
                visitBlockedDates: true,
              },
            },
          },
        },
      },
    }),
    prisma.applicationChange.count({ where: { ...where, status: 'pending' } }),
    prisma.applicationChange.count({ where: { ...where, status: { not: 'pending' } } }),
  ]);

  return {
    open,
    awaitingAck,
    items: rows.map((row) => {
      const after = row.after as { visitDate?: string; applicantTime?: string | null } | null;
      const isOpen = row.status === 'pending';
      return {
        open: isOpen,
        outcome: isOpen ? null : (CHANGE_STATUS_LABEL[row.status] ?? null),
        changeId: row.id,
        applicationId: row.application.id,
        applicantName: row.application.influencer.name,
        campaignTitle: row.application.campaign.titleKo,
        collectsApplicantTime: row.application.campaign.collectsApplicantTime,
        visitWindow: visitWindowFromColumns(row.application.campaign),
        applicationStatus: row.application.status,
        campaignType: row.application.campaign.campaignType,
        currentVisitDate: row.application.visitDate.toISOString().slice(0, 10),
        currentApplicantTime: row.application.applicantTime ?? undefined,
        requestedVisitDate: after?.visitDate ?? '',
        requestedApplicantTime: after?.applicantTime ?? undefined,
        reason: row.reason,
        requestedAt: row.createdAt.toISOString(),
        reviewed: row.reviewedAt !== null,
        notifiedAt: row.createdAt.toISOString(),
        elapsed: formatElapsedKo(row.createdAt, now),
      };
    }),
  };
}

// 팝오버 한 줄(확정 이후 취소). 그 자리에서 처리하지 않는다 — 운영자가 할 일은
// **충원 판단**이라 캠페인 모집 현황을 함께 봐야 하고, 작은 창에 담기지 않는다.
export interface ConfirmedCancelNotification {
  applicationId: string;
  // 「확인완료」가 찍힐 원장 행. 지원건 id로는 특정할 수 없다 — 철회 뒤 다시
  // 취소된 건에는 participation_cancel이 두 줄 남는다.
  changeId: string;
  applicantName: string;
  campaignTitle: string;
  // 이용일 라벨이 갈린다(체험단 `이용일` / 기자단 `발행 가능일`).
  campaignType: CampaignType;
  visitDate: string;
  // D-N. 자리를 채울 시간이 얼마나 남았는지 — 이 알림의 급한 정도 그 자체다.
  // 3일 컷오프 때문에 본인 취소는 항상 3 이상이지만, 관리자가 이용일을 앞당긴
  // 뒤라면 더 작을 수 있어 음수까지 그대로 내보낸다.
  daysUntilVisit: number;
  // 취소 사유(액션이 필수로 받으므로 사실상 non-null).
  reason: string | null;
  // 취소 직전 상태. 확정 정보까지 냈는지 리턴 대기였는지에 따라 충원 난이도와
  // 후속 정리(바우처 회수 등)가 다르다. **필터가 아니라 표시용**이다.
  previousStatus: ApplicationStatus | null;
  // 공통 정렬 키(ISO). 이 종류는 취소 시각이다.
  notifiedAt: string;
  // 서버에서 만든 "2시간 전" — 클라이언트 계산은 SSR 결과와 어긋난다.
  elapsed: string;
}

export interface ConfirmedCancelNotifications {
  // 아직 확인하지 않은 전체 건수 — 뱃지 숫자에 그대로 더해진다.
  pending: number;
  items: ConfirmedCancelNotification[];
}

// 헤더 알림용. **이 종류만 정렬 축이 다르다 — 이용일 임박 순이다.**
//
// 다른 셋이 "오래된 것 위로"인 이유는 기다리는 상대가 있어서다(응답이 늦으면 그만큼
// 손해). 취소는 다르다: 인플루언서는 이미 떠났고 비는 것은 **자리**이며, 마감은
// 취소 시각이 아니라 이용일이다. 어제 취소됐지만 이용일이 40일 뒤인 건보다, 오늘
// 취소됐고 이용일이 나흘 뒤인 건이 급하다 — 후자는 충원할 시간이 나흘뿐이다.
//
// 지원건을 앵커로 조회한다(원장 행이 아니라). 한 건이 취소→철회→재취소를 거치면
// 원장에 두 줄이 남아 같은 사람이 두 번 뜬다.
export async function getConfirmedCancelNotifications(
  now: Date = new Date(),
): Promise<ConfirmedCancelNotifications> {
  const where = NOTIFIABLE_CANCEL_WHERE;
  const today = kstToday(now);

  const [rows, pending] = await Promise.all([
    prisma.application.findMany({
      where,
      orderBy: [{ visitDate: 'asc' }, { id: 'asc' }],
      take: NOTIFICATION_LIMIT,
      select: {
        id: true,
        visitDate: true,
        influencer: { select: { name: true } },
        campaign: { select: { titleKo: true, campaignType: true } },
        // 철회 뒤 재취소된 건은 두 줄이 남는다 — 미확인 중 최신 한 줄만 쓴다.
        changes: {
          where: { ...SELF_CANCEL_WHERE, ackedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, before: true, reason: true, createdAt: true },
        },
      },
    }),
    prisma.application.count({ where }),
  ]);

  return {
    pending,
    items: rows
      // where가 some으로 걸렀으니 빌 수 없지만, 비었다면 보여줄 것이 없다.
      .filter((row) => row.changes.length > 0)
      .map((row) => {
        const change = row.changes[0];
        const before = change.before as ApplicationChangeSnapshot | null;
        const visitDate = row.visitDate.toISOString().slice(0, 10);
        return {
          applicationId: row.id,
          changeId: change.id,
          applicantName: row.influencer.name,
          campaignTitle: row.campaign.titleKo,
          campaignType: row.campaign.campaignType,
          visitDate,
          daysUntilVisit: daysUntil(visitDate, today),
          reason: change.reason,
          previousStatus: before?.status ?? null,
          notifiedAt: change.createdAt.toISOString(),
          elapsed: formatElapsedKo(change.createdAt, now),
        };
      }),
  };
}
