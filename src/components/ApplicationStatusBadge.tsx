import { Badge } from '@/components/ui/badge';
import {
  APPLICATION_STATUS_LABEL,
  applicationStatusLabel,
  isReturnDeadlinePassed,
  type ApplicationStatus,
  type CampaignType,
  type ConfirmationReviewStatus,
} from '@/lib/domain';

// Single source for the application-status badge, shared by the influencer's
// MyPage (신청 현황: MyApplicationsView / MyApplicationDetailView) and the admin
// applicant list (ApplicantsView). Consolidated from three previously-duplicated
// local statusBadge() copies. awaiting_return(리턴 대기)은 노랑 — 인플루언서에게
// "리턴 제출 필요"를 강조하는 색으로 공개·어드민 공통 적용.
export function ApplicationStatusBadge({
  status,
  campaignType,
  paysFee = false,
}: {
  status: ApplicationStatus;
  // 기자단 화면에서 「완료」를 「제출 완료」로 바꿔 부른다. 여러 캠페인이 섞이는
  // 화면(대시보드·회원 상세)은 타입을 모르므로 선택 prop이다 — 그쪽은 기본 라벨.
  campaignType?: CampaignType;
  // 원고료를 지급하는 체험단·PRO도 「제출 완료」로 부른다(paysManuscriptFee).
  // campaignType을 줄 때만 의미가 있다.
  paysFee?: boolean;
}) {
  const label = campaignType
    ? applicationStatusLabel(status, campaignType, paysFee)
    : APPLICATION_STATUS_LABEL[status];
  switch (status) {
    case 'pending':
    case 'under_review':
      return <Badge variant="outline">{label}</Badge>;
    case 'selected':
    case 'confirmation_review':
    case 'confirmed':
    case 'in_progress':
      return <Badge className="bg-blue-600">{label}</Badge>;
    case 'awaiting_return':
      return <Badge className="bg-yellow-600">{label}</Badge>;
    case 'completed':
      return <Badge className="bg-success">{label}</Badge>;
    // 제출 완료(completed)와 한눈에 구분되어야 한다 — 둘 다 초록이면 기자단 목록에서
    // 지급이 끝난 건과 지급을 기다리는 건이 섞여 보인다.
    case 'paid':
      return <Badge className="bg-emerald-800">{label}</Badge>;
    case 'rejected':
    case 'no_show':
      return <Badge variant="destructive">{label}</Badge>;
    case 'cancelled':
      return <Badge variant="secondary">{label}</Badge>;
  }
}

// 리턴 제출 기한이 지난 건에 상태 뱃지와 **나란히** 붙는 표시.
//
// 마감이 지나도 제출 폼은 열려 있으므로(2026-08-24 결정) 상태는 계속 `리턴 대기`다 —
// 상태 뱃지만 보면 늦은 건과 아직 여유 있는 건이 구분되지 않는다. 상태를 새로 만들지
// 않고 뱃지 하나를 더 붙이는 방식은 「일정 변경 요청 중」(ApplicationProgressBadge)과
// 같다: 상태 머신·모집 정원 집계를 흔들지 않으면서 화면에서만 갈라 보인다.
//
// 제출한 뒤(under_review 이후)에는 붙이지 않는다 — 그때는 "안 냈고 늦었다"가 아니라
// "냈는데 늦었다"이고, 그건 어드민 검수 화면의 「기한 경과 제출」이 담당한다.
export function ReturnOverdueBadge({
  status,
  contentDueAt,
}: {
  status: ApplicationStatus;
  contentDueAt?: string;
}) {
  if (status !== 'awaiting_return') return null;
  if (!isReturnDeadlinePassed(contentDueAt, new Date())) return null;
  return <Badge variant="destructive">기한 경과</Badge>;
}

// 확정정보 재제출을 요청해 둔 건인지. 재제출을 요청해도 상태는 `확정정보 검토중`에
// 머물기 때문에(확정 사실과 모집 정원 점유를 유지해야 한다) 상태만으로는 **내가
// 검토할 건**과 **상대 응답을 기다리는 건**이 구분되지 않는다.
//
// 상태까지 함께 보는 이유: 승인 직후에도 하위 상태(approved)는 남고, 수기 데이터
// 수정 같은 예외 경로에서 rejected가 남은 채 다음 단계로 넘어갈 여지가 있다.
export function isConfirmationResubmitPending(
  status: ApplicationStatus,
  confirmationReviewStatus?: ConfirmationReviewStatus,
): boolean {
  return status === 'confirmation_review' && confirmationReviewStatus === 'rejected';
}

// 확정정보 재제출 대기 표시.
//
// **어드민 목록에서는 상태 뱃지를 덧붙이는 게 아니라 대체한다**(호출부가
// isConfirmationResubmitPending으로 가른다). 예전에는 `확정정보 검토중`(파랑) 옆에
// `재제출 대기`(빨강)를 나란히 붙였는데, ① 빨간 `재제출 대기`가 리턴 제출 칼럼의
// `재제출 요청`(리턴 콘텐츠)과 색·말이 겹쳐 어느 쪽 재제출인지 헷갈렸고 ② 파란
// 뱃지가 남아 있어 "지금 내가 검토할 건"처럼 읽혔다.
//
// 이제 이 칼럼은 한 뱃지로 갈린다 — 파랑 `확정정보 검토중`이면 내 차례,
// 노랑 `확정 재제출`이면 상대 차례다. 재제출이 들어오면 하위 상태가 submitted로
// 돌아가므로(saveConfirmationAnswers) 파란 뱃지가 저절로 다시 뜬다.
//
// 색은 보라 — 이 표에서 뱃지로 안 쓰이던 유일한 계열이다. 노랑은 `리턴 대기`,
// 파랑은 바로 이 뱃지와 번갈아 뜨는 `확정정보 검토중`이라 둘 다 쓸 수 없고(짝이
// 비슷하면 가르는 의미가 없다), 초록은 `완료`, 빨강은 `미선정`·`기한 경과`다.
export function ConfirmationResubmitBadge({
  status,
  confirmationReviewStatus,
  audience = 'influencer',
}: {
  status: ApplicationStatus;
  confirmationReviewStatus?: ConfirmationReviewStatus;
  // 같은 사실을 두 쪽이 다르게 읽는다 — 인플루언서에게는 **본인이 해야 할 일**이라
  // 상태 뱃지 옆에 빨갛게 덧붙이고, 관리자에게는 **상대를 기다리는 중**이라 상태
  // 자리를 노랑으로 대신한다. 어드민 목록에 "재제출 필요"라고 쓰면 관리자가 뭘 해야
  // 하는 것처럼 읽혀 검토 대기 건과 구분되지 않는다.
  audience?: 'influencer' | 'admin';
}) {
  if (!isConfirmationResubmitPending(status, confirmationReviewStatus)) return null;
  // 라벨은 상태 칼럼 폭(110px)에 들어가야 한다 — Badge는 whitespace-nowrap이라
  // 길면 접히지 않고 옆 칼럼을 덮는다. `확정정보 재제출 대기`는 그래서 못 쓴다.
  if (audience === 'admin') return <Badge className="bg-purple-600">확정 재제출</Badge>;
  return <Badge variant="destructive">확정정보 재제출 필요</Badge>;
}
