'use client';

import { AlertCircle, Clock } from 'lucide-react';
import { useTransition } from 'react';
import { toast } from 'sonner';

import {
  ApplicationStatusBadge,
  ConfirmationResubmitBadge,
  isConfirmationResubmitPending,
  ReturnOverdueBadge,
} from '@/components/ApplicationStatusBadge';
import { VerifiedSocialBadges, VerifiedSocialRow } from '@/components/SocialVerifiedInfo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';
import { transitionApplicationAction } from '@/lib/actions/application-status';
import {
  APPLICATION_STATUSES,
  applicationFieldConfig,
  applicationStatusLabel,
  formatKstDueDate,
  isConfirmedOrLater,
  isPaidArticle,
  isTerminal,
  nextStatuses,
  type ApplicationStatus,
  type CampaignType,
  type ConfirmationReviewStatus,
  type ReturnContentStatus,
  type VerifiedSocialMap,
} from '@/lib/domain';
import { daysUntil } from '@/lib/kst';

// Row-level pieces of the applicant review table, shared by the per-campaign
// screen (/admin/applicants/[campaignId]) and the global list
// (/admin/applications). Everything here is a pure function of one
// application — nothing needs the surrounding campaign — so the two screens
// differ only in which columns they compose.

// 캠페인 한 건의 지원자 화면에서 쓰는 상태 필터. 그 캠페인의 흐름에 없는 상태는
// 빼고 그린다 — 기자단 화면의 「체험 진행 중」이나 체험단 화면의 「지급 완료」는
// 고를 수 있어 봐야 항상 0건이다. 원고료를 지급하는 체험단·PRO(paysFee)는 체험
// 흐름에 지급 완료가 붙으므로 아무것도 빼지 않는다.
//
// 여러 캠페인이 섞이는 통합 지원내역(AdminApplicationsView)은 이걸 쓰지 않고
// APPLICATION_STATUSES 전체에서 파생한다 — 거기서는 어느 타입에도 속하지 않는
// 상태가 없다.
const EXPERIENCE_ONLY: readonly ApplicationStatus[] = ['in_progress', 'no_show'];
const PUBLISH_ONLY: readonly ApplicationStatus[] = ['paid'];

export function statusFilters(
  campaignType: CampaignType,
  paysFee: boolean,
): { value: 'all' | ApplicationStatus; label: string }[] {
  const hidden = isPaidArticle(campaignType) ? EXPERIENCE_ONLY : paysFee ? [] : PUBLISH_ONLY;
  return [
    { value: 'all' as const, label: '전체' },
    ...APPLICATION_STATUSES.filter((s) => !hidden.includes(s)).map((s) => ({
      value: s,
      label: applicationStatusLabel(s, campaignType, paysFee),
    })),
  ];
}

export const RETURN_CONTENT_STATUS_LABEL: Record<ReturnContentStatus, string> = {
  submitted: '검수 대기',
  approved: '승인됨',
  rejected: '재제출 요청',
};

// ---------------------------------------------------------------------------
// Transition wiring (actions + toast copy), shared by both screens
// ---------------------------------------------------------------------------

// **exhaustive 체크가 없는 switch다** — 반환이 void라 새 상태를 빠뜨려도 컴파일은
// 통과하고 전이만 되고 토스트가 안 뜬다. 상태를 추가하면 여기도 같이 본다.
function notifyTransition(
  from: ApplicationStatus,
  to: ApplicationStatus,
  campaignType: CampaignType,
  paysFee: boolean,
) {
  // Reverse path: under_review → awaiting_return means the admin/brand
  // bounced the return content back for revision.
  if (from === 'under_review' && to === 'awaiting_return') {
    toast.warning('재제출을 요청했습니다.', {
      description: '인플루언서에게 알림톡이 발송됩니다.',
    });
    return;
  }
  switch (to) {
    case 'selected':
      toast.success('지원자를 선정했습니다.', {
        description: '카카오톡 알림톡이 발송됩니다.',
      });
      return;
    case 'rejected':
      toast.info('지원자를 거절했습니다.');
      return;
    case 'confirmed':
      toast.success('참여를 확정 처리했습니다.', {
        description: '관리자 확정으로 표시됩니다.',
      });
      return;
    case 'in_progress':
      toast.success('체험 진행 상태로 변경했습니다.');
      return;
    case 'awaiting_return':
      // 기자단은 이 전이가 곧 대행 참여 확정이다.
      toast.success(
        isPaidArticle(campaignType)
          ? '참여를 확정 처리했습니다. 인플루언서가 바로 콘텐츠를 제출할 수 있습니다.'
          : '체험 완료 — 리턴 대기 상태로 변경했습니다.',
      );
      return;
    case 'under_review':
      toast.success('리턴 검수를 시작합니다.');
      return;
    case 'completed':
      toast.success(
        isPaidArticle(campaignType) || paysFee ? '제출 완료로 처리했습니다.' : '완료 처리했습니다.',
      );
      return;
    case 'paid':
      toast.success('지급 완료로 처리했습니다.');
      return;
    case 'cancelled':
      toast.info('지원을 취소했습니다.');
      return;
    case 'no_show':
      toast.warning('노쇼로 처리했습니다.');
      return;
  }
}

export function useApplicationTransitions(): {
  pending: boolean;
  dispatchTransition: (
    applicationId: string,
    from: ApplicationStatus,
    to: ApplicationStatus,
    campaignType: CampaignType,
    paysFee: boolean,
  ) => void;
} {
  const [pending, startTransition] = useTransition();

  const dispatchTransition = (
    applicationId: string,
    from: ApplicationStatus,
    to: ApplicationStatus,
    campaignType: CampaignType,
    paysFee: boolean,
  ) => {
    startTransition(async () => {
      const result = await transitionApplicationAction({ applicationId, to });
      if (result.ok) notifyTransition(from, to, campaignType, paysFee);
      else toast.error(result.error);
    });
  };

  return {
    pending,
    dispatchTransition,
  };
}

export function transitionLabel(
  from: ApplicationStatus,
  to: ApplicationStatus,
  campaignType: CampaignType,
  paysFee: boolean,
): string {
  if (from === 'pending' && to === 'selected') return '선정';
  if (from === 'pending' && to === 'rejected') return '거절';
  if (from === 'selected' && to === 'confirmed') return '참여 확정';
  if (to === 'in_progress') return '체험 시작';
  // under_review → awaiting_return is the reverse path: admin reviewed
  // the return content and is sending it back for revision.
  if (from === 'under_review' && to === 'awaiting_return') return '재제출 요청';
  // 기자단은 확정 즉시 리턴 대기이므로 이 전이가 곧 대행 참여 확정이다 —
  // 「체험 완료」라고 쓰면 하지도 않은 체험이 끝났다는 말이 된다.
  if (to === 'awaiting_return') return isPaidArticle(campaignType) ? '참여 확정' : '체험 완료';
  if (to === 'under_review') return '검수 시작';
  if (to === 'completed') {
    return isPaidArticle(campaignType) || paysFee ? '제출 완료 처리' : '완료 처리';
  }
  if (to === 'paid') return '지급 완료 처리';
  if (to === 'no_show') return '노쇼';
  return applicationStatusLabel(to, campaignType, paysFee);
}

// ---------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------

export function ReturnContentStatusBadge({ status }: { status: ReturnContentStatus }) {
  switch (status) {
    case 'submitted':
      return (
        <Badge variant="outline" className="border-yellow-600 text-yellow-700">
          {RETURN_CONTENT_STATUS_LABEL.submitted}
        </Badge>
      );
    case 'approved':
      return <Badge className="bg-success">{RETURN_CONTENT_STATUS_LABEL.approved}</Badge>;
    case 'rejected':
      return <Badge variant="destructive">{RETURN_CONTENT_STATUS_LABEL.rejected}</Badge>;
  }
}

// 지원자의 소셜미디어 정보 통합 표시(목록·상세 공용). URL을 저장할 때 항상
// verifiedSocials 스냅샷을 남기므로 스냅샷이 있는 플랫폼만 그린다. 인증 표시는
// 지원자명 옆 뱃지가 전담하므로 행에선 메타데이터·소유권 인증 표기 모두 숨긴다
// (showVerified=false, showOwnership=false) — UI 중복 방지.
export function ApplicantSocials({ socials }: { socials: VerifiedSocialMap | undefined }) {
  const v = socials ?? {};
  const rows: React.ReactNode[] = [];

  if (v.blog)
    rows.push(
      <VerifiedSocialRow key="blog" social={v.blog} showVerified={false} showOwnership={false} />,
    );
  if (v.instagram)
    rows.push(
      <VerifiedSocialRow
        key="ig"
        social={v.instagram}
        showVerified={false}
        showOwnership={false}
      />,
    );
  if (v.youtube)
    rows.push(
      <VerifiedSocialRow key="yt" social={v.youtube} showVerified={false} showOwnership={false} />,
    );

  if (rows.length === 0) return <span className="text-muted-foreground text-sm">-</span>;
  return <div className="space-y-2">{rows}</div>;
}

// 이름 + 인증 뱃지 + 블랙리스트 경고, 아래에 이메일. 블랙리스트 사유·이력은
// 상세 모달이 전담하므로 아이콘도 그쪽을 여는 트리거로만 쓴다.
//
// 상세는 행 전체 클릭으로 열지만, 행에는 포커스가 가지 않는다. 이름을 버튼으로
// 두어 키보드·스크린리더에서도 상세에 도달할 수 있게 한다.
export function ApplicantIdentityCell({
  name,
  email,
  socials,
  blacklisted,
  rejoin = false,
  onOpenDetail,
}: {
  name: string;
  email: string;
  socials: VerifiedSocialMap | undefined;
  blacklisted: boolean;
  // 같은 캠페인에 먼저 참여한 적이 있는 지원건. 관리자 화면만 넘긴다 — 입점사 응답엔
  // 근거(priorParticipations)가 실리지 않아 늘 false다.
  rejoin?: boolean;
  onOpenDetail: () => void;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onOpenDetail}
          className="hover:text-primary min-w-0 truncate font-medium hover:underline"
          title={`${name} 지원 상세 보기`}
        >
          {name}
        </button>
        <VerifiedSocialBadges map={socials ?? {}} />
        {blacklisted && (
          <button type="button" onClick={onOpenDetail} title="블랙리스트 사유 보기">
            <AlertCircle className="size-4 stroke-3 text-red-500" />
          </button>
        )}
        {/* 이름이 잘려도 표시는 남도록 shrink-0. 이전 참여 내역은 상세에서 본다. */}
        {rejoin && (
          <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-xs">
            재참여
          </Badge>
        )}
      </div>
      <div className="text-muted-foreground truncate text-sm">{email}</div>
    </div>
  );
}

// 임박 기준. 3일 이내면 색으로 끌어올린다.
const IMMINENT_DAYS = 3;

// 리턴 마감 D-day 뱃지. **이 칼럼에만 쓴다** — 이용일은 폭 때문에 글자색으로 대신한다
// (아래 visitDateTone).
//
// 아웃라인인 이유: 상태 칼럼의 `기한 경과`·`재제출 요청`이 솔리드라, 여기까지 칠하면
// 한 행에 강한 색 덩어리가 여럿 생겨 정작 상태가 눈에 안 들어온다.
const DDAY_TONE = {
  // 경과 전. 칼럼 전체의 노랑 = 대기 신호와 같은 색.
  warning: 'border-yellow-600 text-yellow-700',
  // 기한이 지난 마감.
  danger: 'border-destructive text-destructive',
} as const;

function DdayBadge({ label, tone }: { label: string; tone: keyof typeof DDAY_TONE }) {
  return (
    <Badge variant="outline" className={DDAY_TONE[tone]}>
      {label}
    </Badge>
  );
}

// 이용일은 **뱃지 대신 글자색**으로 급한 정도를 알린다. 뱃지를 붙이면 이용 시간까지
// 있는 행(collectsApplicantTime 캠페인, 실데이터의 약 1/4)이 `2026-09-18 14:00 [D-3]`
// 이라 칼럼이 185px까지 벌어지고, 그만큼 표가 넓어지면 가로 스크롤이 난다. 잔여 일수를
// 숫자로 봐야 하는 자리는 리턴 제출 칼럼의 마감 뱃지 하나로 족하다 — 이용일은 "지금
// 챙겨야 하는지"만 알면 되고, 순서는 이 칼럼 정렬이 이미 준다.
function visitDateTone(visitDate: string, today: string | undefined): string | undefined {
  if (!today) return undefined;
  const days = daysUntil(visitDate, today);
  // 지난 이용일은 아주 약간만 죽인다. muted까지 내리면 바로 아래 인원 줄과 무게가
  // 같아져 어느 쪽이 주된 값인지 흐려진다.
  if (days < 0) return 'text-foreground/70';
  return days <= IMMINENT_DAYS ? 'text-destructive font-medium' : undefined;
}

export function ApplicantScheduleCell({
  visitDate,
  applicantTime,
  numAdults,
  numChildren,
  campaignType,
  today,
}: {
  visitDate: string;
  applicantTime?: string;
  numAdults: number;
  numChildren: number;
  // 인원을 받지 않는 타입(기자단)에서 "성인 0 · 소아 0" 줄을 지우기 위해 필요하다.
  // 날짜는 라벨 없이 값만 그리는 칼럼이라 라벨 분기는 없다 — 칼럼 헤더가 설명한다.
  campaignType: CampaignType;
  // KST 오늘(YYYY-MM-DD). 목록 화면만 D-day를 붙인다 — 상세 모달처럼 한 건만
  // 보는 자리에서는 남은 일수가 우선순위 판단에 쓰이지 않는다.
  today?: string;
}) {
  const { collectsHeadcount } = applicationFieldConfig(campaignType);
  return (
    <div className="text-sm">
      {/* 날짜와 이용 시간은 한 덩어리다 — 같이 "언제"를 말하므로 쪼개지 않는다.
          다만 **줄바꿈은 허용한다**(TableCell 기본 nowrap 해제): 시간까지 붙은
          `2026-09-18 14:00`은 칼럼을 좁히면 넘치는데, nowrap이면 옆 칼럼을 덮는다
          (문의 목록에서 실제로 났던 사고다). 넘칠 때 공백에서 접히면 그 행만 두 줄이
          되고 표는 멀쩡하다 — 폭이 넉넉하면 평소처럼 한 줄이다. */}
      <div className={cn('whitespace-normal', visitDateTone(visitDate, today))}>
        {visitDate}
        {applicantTime ? ` ${applicantTime}` : ''}
      </div>
      {collectsHeadcount && (
        <div className="text-muted-foreground">
          성인 {numAdults} · 소아 {numChildren}
        </div>
      )}
    </div>
  );
}

// 리턴 대기 건의 마감 표기. 날짜와 D±N, 그리고 경과 여부까지 **한 계산에서** 낸다 —
// 색과 부호가 따로 계산되면 경계에서 서로 어긋난다.
//
// 마감 instant는 항상 그 날 24:00 KST이므로 "경과 = today가 마감일을 지났다"와
// isReturnDeadlinePassed(instant 비교)는 같은 답을 준다. 달력일 쪽을 쓰는 이유는
// 기준일을 서버가 준 today로 고정해 자정 경계 hydration 불일치를 피하기 위해서다.
// 그래서 **마감 당일은 하루 종일 D-day**이고, 경과는 다음 날부터다.
//
// 뱃지 모양은 이용일과 공유하지만(DdayBadge) 라벨 계산은 VisitDdayBadge를 쓰지 않는다:
// 그건 지난 날짜에 null을 돌려준다(끝난 이용일의 D-N은 의미가 없다). 리턴 마감은
// 반대로 경과분이 제일 급한 정보라 D+N을 그려야 한다.
function returnDue(contentDueAt: string, today: string) {
  const date = formatKstDueDate(contentDueAt);
  const days = daysUntil(date, today);
  return {
    date,
    dday: days === 0 ? 'D-day' : days > 0 ? `D-${days}` : `D+${-days}`,
    overdue: days < 0,
    // 뱃지를 붙일지. 임박(3일 이내)·당일·경과만 단다 — 아직 2주 남은 건까지 뱃지를
    // 달면 리턴 대기 행마다 뱃지가 하나씩 붙어, 정작 지금 챙겨야 하는 건이 묻힌다.
    // 여유 있는 건은 날짜만 있어도 충분하고, 순서는 이 칼럼 정렬이 준다.
    urgent: days <= IMMINENT_DAYS,
  };
}

// 어드민 목록의 후기 칸. 목록에서는 첫 링크만 걸고 개수를 덧붙인다 — 링크가 10개일
// 수 있어 전부 늘어놓으면 행 높이가 무너진다. 나머지는 상세 모달에서 본다.
//
// **검수 상태 뱃지는 `재제출 요청`만 남긴다**(2026-09-15). 나머지 둘은 상태 칼럼과
// 1:1이라 같은 말을 두 번 하고 있었다 — under_review를 드나드는 경로가
// reviewReturnContentAction 하나뿐이라(범용 전이 액션이 그 상태를 거부한다) 구조적으로
// 어긋날 수가 없다: `검수 대기`=`리턴 검수 중`, `승인됨`=`완료`/`제출 완료`/`지급 완료`.
// 반면 `재제출 요청`은 상태가 `리턴 대기`로 되돌아가므로 상태 칼럼만 봐서는 한 번도
// 안 낸 건과 구분되지 않는다. 남은 뱃지 하나가 곧 "이 건은 어긋나 있다"는 표시가 된다.
//
// 뱃지를 상태 칼럼으로 옮기지 않은 이유: `재제출 요청`은 **검수 결과**라 제출 칸에
// 속하고, `기한 경과`는 지원건의 상태라 상태 칼럼에 속한다. 둘을 한 칸에 몰면
// 좁은 상태 칼럼에서 뱃지 셋이 겹친다.
export function ReturnContentCell({
  status,
  returnContent,
  contentDueAt,
  today,
  onOpenReturn,
}: {
  status: ApplicationStatus;
  returnContent:
    | { links: readonly { url: string }[]; status: ReturnContentStatus }
    | null
    | undefined;
  // 리턴 마감 instant(ISO). 아직 안 낸 건에 한해 `대기 중` 자리를 대신한다.
  contentDueAt?: string;
  // KST 오늘(YYYY-MM-DD) — 서버가 계산해 내려준다.
  today: string;
  // 「리턴 확인하기」가 부른다 — 상세 모달을 **리턴 콘텐츠 탭**으로 연다.
  onOpenReturn: () => void;
}) {
  const first = returnContent?.links[0];
  // 아직 받을 게 남은 건. 재제출 요청 건은 **제출본과 마감을 동시에** 갖는다 —
  // 반려된 글은 그대로 남고(제자리 update, 이력은 다음 제출 때 생긴다) 상태는
  // `리턴 대기`로 돌아가므로, 링크 분기에서 일찍 빠져나가면 마감이 묻힌다.
  const waiting = status === 'awaiting_return';
  const due = waiting && contentDueAt ? returnDue(contentDueAt, today) : null;
  // 상태까지 함께 보는 이유는 ReturnOverdueBadge와 같다 — 반려된 뒤 취소로 넘어간
  // 건에도 rejected가 남아 있어, 상태를 안 보면 "곧 다시 낼 건"처럼 읽힌다.
  const resubmitRequested = waiting && returnContent?.status === 'rejected';
  // **운영자가 지금 손대야 하는 건.** 상태 칼럼의 `리턴 검수 중` 뱃지는 무채색
  // outline이라(pending과 같은 스타일) 목록을 훑을 때 묻힌다. 그렇다고
  // ApplicationStatusBadge의 색을 바꾸면 **인플루언서 마이페이지에도 함께 적용된다** —
  // 그쪽에서 검수 중은 기다리기만 하면 되는 단계라 강조하면 "내가 뭘 해야 하나"로
  // 읽힌다. 그래서 어드민 전용인 이 칸에서만 신호를 세운다.
  const needsReview = status === 'under_review';

  if (!first && !waiting) return <span className="text-muted-foreground text-sm">-</span>;
  return (
    <div className="space-y-1">
      {/* 예전에는 첫 링크를 새 탭으로 바로 열었다. 그러면 **검수에 필요한 나머지가
          전부 빠진다** — 글이 여러 건이면 첫 건만 보이고, 배너 자기신고·키워드 검사·
          정산 서류·체험 사진/영상은 어디에도 없다. 상세의 리턴 탭이 그 전부를 한 자리에
          모아 두므로 그쪽으로 보낸다(외부 글은 거기서 링크로 연다). */}
      {first && (
        <button
          type="button"
          onClick={onOpenReturn}
          className="text-primary flex items-center gap-1 text-sm hover:underline"
        >
          리턴 확인하기
          {returnContent && returnContent.links.length > 1 && ` (${returnContent.links.length})`}
        </button>
      )}
      {/* 라벨·색을 상세 모달·제출 기록과 한 곳에서 공유한다. */}
      {resubmitRequested && <ReturnContentStatusBadge status="rejected" />}
      {/* 라벨은 상세와 공유하되 **색은 채운다** — ReturnContentStatusBadge의 노란
          outline은 이미 그 건을 열어본 상세에서는 충분하지만, 수십 줄을 훑는 목록에서는
          테두리만으로 눈에 걸리지 않는다. 같은 칸의 마감 노랑과 겹치지 않는다:
          마감 줄·D-day 뱃지는 waiting(리턴 대기)일 때만 뜨고, 이 뱃지는 그 다음
          단계라 둘이 동시에 나오지 않는다. */}
      {needsReview && (
        <Badge className="bg-yellow-600">{RETURN_CONTENT_STATUS_LABEL.submitted}</Badge>
      )}
      {/* 마감 줄과 남은 일수 뱃지는 **같은 색**이되 줄과 모양이 갈린다 — 색이 곧
          급한 정도라 날짜에서 빼면 훑을 때 신호가 약해지고, 한 줄에 같은 크기로
          이어 놓으면 `2026-09-27 D-12`가 한 덩어리로 읽혀 날짜가 눈에 안 들어온다.
          줄을 나누는 또 다른 이유는 폭이다 — 좁은 칼럼에 날짜와 뱃지를 나란히 넣으면
          `D-day`처럼 긴 라벨에서 넘친다. 이 칸은 링크·뱃지가 이미 세로로 쌓이는
          자리라 한 줄 더 쌓여도 생김새가 어긋나지 않는다. */}
      {waiting && due && (
        <div
          className={cn(
            'flex items-center gap-1 text-sm',
            due.overdue ? 'text-destructive' : 'text-yellow-600',
          )}
        >
          <Clock className="h-4 w-4 shrink-0" />
          <span>{due.date}</span>
        </div>
      )}
      {/* 뱃지는 지금 챙겨야 하는 건에만 — 임박·당일·경과(due.urgent). 여유 있는 건은
          위 날짜 줄로 끝난다. 마감이 아직 안 정해진 건은 날짜 줄이
          없으므로 뱃지 자리에 예전 문구를 남겨 칸이 비지 않게 한다. */}
      {waiting && !due && <DdayBadge label="대기 중" tone="warning" />}
      {waiting && due?.urgent && (
        <DdayBadge label={due.dday} tone={due.overdue ? 'danger' : 'warning'} />
      )}
    </div>
  );
}

export function ApplicationStatusCell({
  status,
  campaignType,
  paysFee,
  confirmedByAdmin,
  confirmationReviewStatus,
  contentDueAt,
}: {
  status: ApplicationStatus;
  campaignType: CampaignType;
  // 원고료 지급 체험단·PRO도 completed를 「제출 완료」로 부른다.
  paysFee: boolean;
  confirmedByAdmin: boolean;
  // 재제출을 요청해 둔 건에 「재제출 대기」를 덧붙인다 — 상태는 계속 `확정정보
  // 검토중`이라, 상태 뱃지만 보면 **내가 검토할 건**과 **상대 응답을 기다리는 건**이
  // 섞여 보인다. 검토 대기만 골라내려면 목록에서 갈라져야 한다.
  confirmationReviewStatus?: ConfirmationReviewStatus;
  // 리턴 마감 instant(ISO). 기한이 지난 리턴 대기 건에 「기한 경과」를 덧붙인다 —
  // 목록에서 늦은 건을 골라내려면 상태 칼럼만 봐도 알 수 있어야 한다.
  contentDueAt?: string;
}) {
  // 확정정보 재제출 대기 건은 상태 뱃지를 **대신한다** — 덧붙이면 파란 `확정정보
  // 검토중`이 남아 내가 검토할 건처럼 읽히고, 뱃지가 둘로 늘어 좁은 칼럼이 두 줄이
  // 된다. 재제출이 들어오면 하위 상태가 submitted로 돌아가 파란 뱃지가 다시 뜬다.
  const awaitingConfirmationResubmit = isConfirmationResubmitPending(
    status,
    confirmationReviewStatus,
  );
  return (
    <div className="flex flex-col gap-1.5">
      {!awaitingConfirmationResubmit && (
        <ApplicationStatusBadge status={status} campaignType={campaignType} paysFee={paysFee} />
      )}
      <ReturnOverdueBadge status={status} contentDueAt={contentDueAt} />
      <ConfirmationResubmitBadge
        status={status}
        confirmationReviewStatus={confirmationReviewStatus}
        audience="admin"
      />
      {/* 확정이 유효한 상태에서만 표시 — 확정을 되돌리거나 취소·노쇼가 되면
          플래그가 남아있어도 붙이지 않는다. */}
      {confirmedByAdmin && isConfirmedOrLater(status) && (
        <Badge variant="outline" className="border-blue-500 text-blue-600">
          관리자 확정
        </Badge>
      )}
    </div>
  );
}

export function TransitionActions({
  status,
  campaignType,
  paysFee,
  pending,
  onTransition,
}: {
  status: ApplicationStatus;
  // 흐름마다 다음 단계도, 종착점도 다르다 — 타입을 모르면 기자단의 「지급 완료
  // 처리」 버튼이 isTerminal(completed)에 걸려 영원히 렌더되지 않는다. 원고료를
  // 지급하는 체험단·PRO(paysFee)도 같은 이유로 지급 여부를 함께 받는다.
  campaignType: CampaignType;
  paysFee: boolean;
  pending: boolean;
  onTransition: (to: ApplicationStatus) => void;
}) {
  if (isTerminal(status, campaignType, paysFee)) return null;

  // under_review = return content is awaiting review. Approve/reject runs
  // through the dedicated review form in the detail dialog (which also
  // captures the optional reviewNote) — hide the inline transition buttons
  // so admins/brands route through that flow.
  if (status === 'under_review') return null;

  // confirmation_review = 제출된 확정정보가 검토를 기다리는 중. 승인/재제출 요청은
  // 상세 모달의 확정 정보 검토 폼(재제출 사유를 함께 받는다)이 담당한다 — 위
  // under_review와 같은 이유로 인라인 전이 버튼을 숨긴다.
  if (status === 'confirmation_review') return null;

  // Hidden admin transitions:
  // - `cancelled` is influencer-driven (mypage), not an admin action.
  // - `under_review` only happens when the influencer submits return content
  //   (submitReturnContentAction); the admin must not start review with no
  //   submission, so we never offer awaiting_return → under_review here.
  // - `confirmation_review`는 인플루언서가 확정 정보를 제출해야 진입한다 — 제출
  //   없이 관리자가 검토 단계로 밀어 넣을 수 없다(위 under_review와 같은 규약).
  // `confirmed`(참여 확정)는 원칙적으로 인플루언서 몫이지만, 운영자가 대신
  // 처리할 수 있도록 허용한다(확정 시 confirmedByAdmin=true로 표시됨).
  const next = nextStatuses(status, campaignType, paysFee).filter(
    (s) => s !== 'cancelled' && s !== 'under_review' && s !== 'confirmation_review',
  );
  if (next.length === 0) return null;

  return (
    <>
      {next.map((to) => (
        <Button
          key={to}
          variant={
            to === 'selected' || to === 'completed' || to === 'confirmed' || to === 'paid'
              ? 'default'
              : 'outline'
          }
          size="sm"
          disabled={pending}
          onClick={() => onTransition(to)}
        >
          {transitionLabel(status, to, campaignType, paysFee)}
        </Button>
      ))}
    </>
  );
}
