import type { ConfirmationReviewStatus } from './application-confirmation';
// 타입만 주고받는 순환 참조다(저쪽은 ApplicationStatus를 가져간다) — `import type`이라
// 런타임 모듈 그래프에는 남지 않는다.
import type { UsageFile } from './application-usage-info';
import { applicationFieldConfig, isPaidArticle, type CampaignType } from './campaign';

export type ApplicationStatus =
  | 'pending'
  | 'selected'
  // 확정정보를 정의한 캠페인에서만 거치는 단계. 인플루언서가 참여 확정과 함께 낸
  // 확정정보를 관리자가 승인해야 confirmed(체험단)/awaiting_return(기자단)로 간다.
  // 확정정보가 없는 캠페인과 관리자 대행 확정은 건너뛴다.
  | 'confirmation_review'
  | 'confirmed'
  | 'rejected'
  | 'in_progress'
  | 'awaiting_return'
  | 'under_review'
  | 'completed'
  // 기자단 전용 종착점. 검수 통과(completed = 제출 완료) 이후 지출부서가 지급을
  // 마치면 관리자가 수동으로 옮긴다 — 지급 자체는 시스템 밖에서 이뤄진다.
  | 'paid'
  | 'cancelled'
  | 'no_show';

export const APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  'pending',
  'selected',
  'confirmation_review',
  'confirmed',
  'rejected',
  'in_progress',
  'awaiting_return',
  'under_review',
  'completed',
  'paid',
  'cancelled',
  'no_show',
] as const;

// 선정 결과 통보 시점 — 지원 완료 토스트 · 신청 목록 · 신청 상세 세 곳이 같은 문장을
// 쓴다. 이전에 "이메일·알림톡으로 안내" / "선정자 발표일"로 적혀 있던 것을 실제 운영에
// 맞춰 고칠 때 세 곳을 따로 찾아 고쳐야 했다. 한곳에 둬서 다시 갈라지지 않게 한다.
export const SELECTION_RESULT_NOTICE =
  '선정 결과는 방문/이용일 기준 1~2주 전 알림톡으로 안내해 드립니다.';

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  pending: '검토 대기',
  selected: '선정됨',
  confirmation_review: '확정정보 검토중',
  confirmed: '참여 확정',
  rejected: '거절됨',
  in_progress: '체험 진행 중',
  awaiting_return: '리턴 대기',
  under_review: '리턴 검수 중',
  completed: '완료',
  paid: '지급 완료',
  cancelled: '취소',
  no_show: '노쇼',
};

// 기자단 화면에서만 덮어쓰는 라벨. 기자단의 completed는 "끝"이 아니라 "원고는 다
// 냈고 이제 돈이 나갈 차례"라서 '완료'라고 부르면 지급까지 끝난 것처럼 읽힌다.
//
// 여러 캠페인이 섞이는 화면(어드민 통합 지원내역의 상태 필터)은 기본 라벨을 쓴다 —
// 거기서는 한 라벨이 두 뜻을 갖는 편이 타입별로 목록이 갈리는 것보다 낫다.
const PAID_ARTICLE_STATUS_LABEL: Partial<Record<ApplicationStatus, string>> = {
  completed: '제출 완료',
};

//
// 원고료를 지급하는 체험단·PRO(paysFee)도 같은 라벨을 쓴다 — 검수 승인 뒤 지급 완료
// 단계가 남는 것은 기자단과 같다(application-state.ts).
export function applicationStatusLabel(
  status: ApplicationStatus,
  campaignType: CampaignType,
  paysFee: boolean,
): string {
  if (isPaidArticle(campaignType) || paysFee) {
    return PAID_ARTICLE_STATUS_LABEL[status] ?? APPLICATION_STATUS_LABEL[status];
  }
  return APPLICATION_STATUS_LABEL[status];
}

// 어드민 통계 카드의 묶음. 두 화면(캠페인별 지원자·통합 지원내역)이 같은 배열을
// 각자 하드코딩하고 있었다 — 상태가 늘 때 한쪽만 고치면 카드 합이 전체 건수와
// 어긋나는데, 배열이라 컴파일러가 잡아주지 않는다.
export const IN_PROGRESS_STATUSES: readonly ApplicationStatus[] = [
  'selected',
  'confirmation_review',
  'confirmed',
  'in_progress',
  'awaiting_return',
];

// "완료" 묶음 — 기자단의 지급 완료까지 넣어야 어느 카드에도 안 세어지는 건이 없다.
export const COMPLETED_STATUSES: readonly ApplicationStatus[] = ['completed', 'paid'];

// 더 이상 운영자의 손이 필요 없는 상태. 어드민 상태 필터를 두 줄로 가르는 기준이다.
//
// isTerminal(application-state.ts)을 쓰지 않는 이유: 그쪽은 캠페인 타입마다 답이 다른데
// (기자단은 completed 뒤에 paid가 남는다) 이 필터는 여러 타입의 행이 섞이는 화면에도
// 걸린다. 여기서는 "화면에서 어느 줄에 놓을까"만 정하므로 타입과 무관한 하나면 된다.
const ENDED_STATUSES: readonly ApplicationStatus[] = [
  'completed',
  'paid',
  'rejected',
  'cancelled',
  'no_show',
];

// 상태 목록을 진행 중 / 종료 두 줄로 가른다.
//
// **주어진 목록에서 나누기만 한다** — 두 배열을 각각 손으로 적으면 상태를 추가할 때
// 어느 쪽에도 안 넣어 필터에서 조용히 사라질 수 있다. 입력을 분배하는 형태라 모든
// 상태가 정확히 한 줄에 들어가는 것이 구조로 보장된다.
export function splitStatusesByProgress<T extends { value: 'all' | ApplicationStatus }>(
  items: readonly T[],
): { ongoing: T[]; ended: T[] } {
  const ongoing: T[] = [];
  const ended: T[] = [];
  for (const item of items) {
    // 'all'은 전체를 여는 자리라 진행 줄 맨 앞에 둔다.
    if (item.value !== 'all' && ENDED_STATUSES.includes(item.value)) ended.push(item);
    else ongoing.push(item);
  }
  return { ongoing, ended };
}

// 인플루언서 마이페이지에서 4개 탭으로 분류할 때 사용한다. 생명주기 한 단계씩만
// 담아 한 탭에 성격이 다른 건이 섞이지 않게 한다:
//   applied   = 심사 대기 중 (pending)
//   selected  = 선정 후 진행 중 (selected / confirmation_review / confirmed /
//                in_progress / awaiting_return)
//   completed = 리턴 콘텐츠 제출 완료 (under_review / completed / paid)
//   closed    = 진행되지 않고 끝난 건 (rejected / cancelled / no_show)
export const MY_APPLICATION_BUCKETS = ['applied', 'selected', 'completed', 'closed'] as const;

export type MyApplicationBucket = (typeof MY_APPLICATION_BUCKETS)[number];

export function bucketForApplicationStatus(status: ApplicationStatus): MyApplicationBucket {
  switch (status) {
    case 'pending':
      return 'applied';
    case 'selected':
    case 'confirmation_review':
    case 'confirmed':
    case 'in_progress':
    case 'awaiting_return':
      return 'selected';
    case 'under_review':
    case 'completed':
    case 'paid':
      return 'completed';
    case 'rejected':
    case 'cancelled':
    case 'no_show':
      return 'closed';
  }
}

// 한 버킷(탭)에 들어가는 status들, APPLICATION_STATUSES 순서대로. 마이페이지 상태
// 필터가 "선택한 탭 안의 상태만" 보여주는 데 쓴다 — bucketForApplicationStatus에서
// 파생하므로 매핑이 바뀌어도 따로 손볼 목록이 없다.
export function statusesInBucket(bucket: MyApplicationBucket): readonly ApplicationStatus[] {
  return APPLICATION_STATUSES.filter((status) => bucketForApplicationStatus(status) === bucket);
}

export interface Application {
  id: string;
  campaignId: string;
  influencerId: string;
  visitDate: string;
  // HH:MM (24h). Present only when the campaign opted in via
  // Campaign.collectsApplicantTime; otherwise undefined.
  applicantTime?: string;
  numAdults: number;
  numChildren: number;
  appliedAt: string;
  status: ApplicationStatus;
  // True when an admin/brand confirmed participation on the influencer's behalf
  // (vs. influencer self-confirm). Drives the "관리자 확정" marker.
  confirmedByAdmin?: boolean;
  // ISO instant when participation was confirmed (either path). Undefined until
  // confirmed.
  confirmedAt?: string;
  // 확정정보 검토의 하위 상태와 재제출 사유. **undefined = 검토 대상이 아님**
  // (확정정보 미정의 캠페인 · 관리자 대행 확정).
  //
  // 리뷰어 뷰와 본인 뷰 **양쪽**에 싣는다 — 재제출 사유는 리턴 콘텐츠 검수 메모와
  // 같이 원래 인플루언서에게 전달하려고 쓰는 문구다(매너 온도·연락처처럼 가리는
  // 값이 아니다). 가리면 인플루언서가 무엇을 왜 다시 내야 하는지 알 수 없다.
  confirmationReviewStatus?: ConfirmationReviewStatus;
  confirmationReviewNote?: string;
  // ISO instant the confirmation answers were last saved — the version a
  // reviewer saw. Sent back with the review decision (reviewConfirmationAnswersAction).
  confirmationAnswersAt?: string;
  // ISO instant of the return-content submission deadline. Present once the
  // application reaches awaiting_return; undefined before that. Not sensitive —
  // it's the influencer's own deadline, so it appears in both the public and
  // reviewer views.
  contentDueAt?: string;
  // 관리자가 이 지원건에 올려준 콘텐츠 작성용 이미지 URL. 배열 순서 = 노출 순서.
  // 민감 정보가 아니라 인플루언서가 받아 쓰는 소재라 리뷰어·본인 뷰 모두에 실린다.
  // 목록 행 DTO에는 담지 않는다 — 상세에서만 쓴다.
  contentAssetUrls?: string[];
  // 확정 이후 관리자·입점사가 전달한 이용권·바우처와 안내 문구(application-usage-info.ts).
  //
  // **양쪽이 같은 값을 본다** — 전달하는 쪽과 받는 쪽이 다른 것을 보면 "보냈는데 못
  // 받았다"를 확인할 방법이 없어진다. 그래서 리뷰어·본인 뷰를 가르지 않는다.
  // contentAssetUrls와 같이 목록 행 DTO에는 담지 않는다 — 상세에서만 쓴다.
  //
  // files의 값은 공개 URL이 아니라 **비공개 버킷 경로**다. 화면은 이 경로로
  // createApplicationAttachmentUrlAction을 불러 그때그때 서명 URL을 받는다.
  usageFiles?: UsageFile[];
  usageNote?: string;
  // 마지막으로 전달·수정한 시각(ISO). 양쪽 화면에 "언제 전달됐는지"로 보여준다.
  usageInfoUpdatedAt?: string;
}

// 지원건별 운영자 메모의 길이 상한. 자유 서술이라 넉넉히 두되, 상한이 없으면 실수로
// 붙여넣은 로그 한 뭉치가 그대로 들어간다. 폼과 서버 액션이 같은 값을 본다.
export const APPLICATION_ADMIN_MEMO_MAX_LENGTH = 2000;

// 신청에는 **인증된 프로필 번호**가 있어야 한다(2026-12-01). 예전에는 번호가 없는 계정이
// 신청 폼에 적은 번호를 인증 없이 프로필에 채웠다 — 남의 번호를 적으면 그 번호가 내 계정에
// 묶여 주인의 가입이 막히고 선정·리턴 알림톡이 주인에게 갔다. 번호 등록은 휴대폰 인증을
// 거치는 「내 정보」가 유일한 통로다. 신청 폼과 서버가 같은 문구를 쓴다.
export const PHONE_REQUIRED_TO_APPLY_MESSAGE =
  '신청하려면 먼저 「내 정보」에서 휴대폰 인증으로 연락처를 등록해주세요.';

// ── 인원(성인·소아) 상한 ──────────────────────────────────────────────────────
// 캠페인이 정한 기준인원(baseHeadcount) 안에서만 고를 수 있다. 신청 폼·마이페이지
// 수정 창·두 서버 액션이 **모두 이 아래 함수들을 근거로 쓴다** — 한 곳이라도 따로
// 계산하면 "폼은 통과했는데 저장이 거절되는" 사고가 난다.

// 이 신청 건이 고를 수 있는 총 인원 상한.
//
// priorTotal은 기존 신청을 수정할 때 **이미 저장돼 있던** 총 인원이다. 관리자가
// 나중에 기준인원을 줄이면 저장값이 상한보다 클 수 있는데, 그 건의 상한은 저장값으로
// 둔다(줄이는 건 되고 늘리는 건 안 된다). 수정 창은 날짜만 고치러 들어오는 자리이기도
// 해서, 무관한 사유로 저장이 막히면 사용자가 1:1 문의로 흘러간다.
export function applicationHeadcountLimit(
  campaign: { campaignType: CampaignType; baseHeadcount?: number | null },
  priorTotal = 0,
): number {
  return Math.max(campaign.baseHeadcount ?? 0, priorTotal);
}

// 드롭다운 선택지. 성인은 최소 1명(신청자 본인), 소아는 잔여 자리만큼.
export function adultHeadcountOptions(limit: number): number[] {
  return Array.from({ length: Math.max(limit, 1) }, (_, i) => i + 1);
}

export function childHeadcountOptions(limit: number, numAdults: number): number[] {
  return Array.from({ length: Math.max(limit - numAdults, 0) + 1 }, (_, i) => i);
}

// 신청 액션·수정 액션·클라이언트가 함께 보는 단일 관문. 통과면 null, 아니면 그대로
// 보여줄 한국어 사유.
export function validateApplicationHeadcount(
  campaign: { campaignType: CampaignType; baseHeadcount?: number | null },
  input: { numAdults: number; numChildren: number },
  opts: { priorTotal?: number } = {},
): string | null {
  // 기자단은 업장을 방문하지 않아 인원 개념이 없다 — 폼이 입력을 감추고 0/0으로
  // 보낸다. 값이 들어오면 폼 밖에서 온 요청이다.
  if (!applicationFieldConfig(campaign.campaignType).collectsHeadcount) {
    return input.numAdults !== 0 || input.numChildren !== 0
      ? '이 캠페인은 인원을 입력받지 않습니다.'
      : null;
  }
  if (!Number.isInteger(input.numAdults) || !Number.isInteger(input.numChildren)) {
    return '인원은 정수로 입력해주세요.';
  }
  const total = input.numAdults + input.numChildren;
  if (input.numAdults < 0 || input.numChildren < 0 || total < 1) {
    return '인원은 1명 이상이어야 합니다.';
  }
  // 성인 0명은 받지 않는다 — 신청자 본인이 가는 자리라 소아만 있는 건은 성립하지
  // 않는다. 폼의 성인 셀렉트도 1부터 시작하므로(adultHeadcountOptions) 여기서 함께
  // 막지 않으면 "고를 수 없는 값이 저장은 되는" 상태가 남는다.
  if (input.numAdults < 1) {
    return '성인 인원은 1명 이상이어야 합니다.';
  }
  // 인원을 받는 캠페인인데 기준인원이 비어 있으면 데이터 사고다. 조용히 통과시키면
  // 상한이 없던 시절로 되돌아가므로 막고 관리자에게 보낸다.
  if (campaign.baseHeadcount == null) {
    return '이 캠페인의 기준인원이 설정되지 않았습니다. 관리자에게 문의해주세요.';
  }
  const limit = applicationHeadcountLimit(campaign, opts.priorTotal ?? 0);
  if (total > limit) {
    return `인원은 최대 ${limit}명까지 선택할 수 있습니다. 추가 인원은 자사몰에서 예약해주세요.`;
  }
  return null;
}
