import type { ApplicationStatus } from './application';
import { isPaidArticle, type CampaignType } from './campaign';

// 지원 상태 머신. **캠페인 타입마다 표가 다르다** (2026-08-14):
//
//   체험 흐름 (체험단·이벤트·PRO) — 선정 → 참여확정 → 체험 진행 → 리턴 대기 → 검수 → 완료
//   발행 흐름 (기자단)           — 선정 → (확정 즉시) 리턴 대기 → 검수 → 제출완료 → 지급완료
//
// **원고료를 지급하는 체험단·PRO**(paysManuscriptFee, 2026-11-27)는 체험 흐름을 그대로
// 따르다가 끝에 발행 흐름의 지급 단계가 붙는다 — 검수 → 제출완료 → 지급완료. 그래서
// 전이 판정 함수들은 타입과 함께 **원고료 지급 여부(paysFee)를 필수 인자**로 받는다.
// 선택 인자로 두면 지급을 모르는 호출부가 조용히 「지급 완료 처리」를 막는다.
//
// 표를 합집합 하나로 두지 않는 이유: `paid`(지급완료)는 기자단 전용이고
// `in_progress`·`no_show`는 체험단 전용이라 **양방향 배제**다. 합치면
// canTransition('completed', 'paid')가 체험단에서도 통과해 어드민 화면의 「지급 완료
// 처리」 버튼을 서버가 막지 못한다. 그래서 타입 인자를 **선택이 아니라 필수**로 둔다 —
// 기본값이 곧 합집합이라 같은 구멍이 생기고, 필수면 컴파일러가 호출부를 전부 뽑아준다.

const EXPERIENCE_TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  pending: ['selected', 'rejected', 'cancelled'],
  // selected → confirmation_review / confirmed is influencer-driven (mypage
  // participation confirm). 확정정보를 정의한 캠페인이면 검토 단계로, 아니면 곧장
  // 확정으로 간다 — **두 갈래를 모두 남겨야** 한다(관리자 대행 확정도 곧장 간다).
  // Admin can still cancel / no_show a never-confirmed selection.
  selected: ['confirmation_review', 'confirmed', 'cancelled', 'no_show'],
  // 승인은 reviewConfirmationAnswersAction만 통과시킨다(transitionApplicationAction은
  // 이 상태를 거부한다) — 하위 상태·이력이 함께 움직여야 하기 때문이다.
  confirmation_review: ['confirmed', 'cancelled', 'no_show'],
  confirmed: ['in_progress', 'cancelled', 'no_show'],
  rejected: [],
  in_progress: ['awaiting_return', 'no_show', 'cancelled'],
  awaiting_return: ['under_review', 'cancelled'],
  under_review: ['completed', 'awaiting_return'],
  completed: [],
  paid: [], // 이 흐름엔 지급이 없다
  cancelled: [],
  no_show: [],
};

const PUBLISH_TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  pending: ['selected', 'rejected', 'cancelled'],
  // 참여 확정이 **상태로 남지 않는다** — 확정 즉시 리턴 대기이고, 확정 사실은
  // confirmedAt 컬럼이 보존한다(application-confirm.ts).
  // **확정정보를 정의한 기자단 캠페인은 예외** — 검토 단계를 거치므로 리턴 대기가
  // 늦춰지고, 리턴 마감(contentDueAt)도 승인 시점에 잡힌다.
  selected: ['confirmation_review', 'awaiting_return', 'cancelled'],
  confirmation_review: ['awaiting_return', 'cancelled'],
  // 자동 전이 이전에 확정돼 confirmed에 멈춰 있는 행의 구제 경로.
  confirmed: ['awaiting_return', 'cancelled'],
  rejected: [],
  in_progress: [], // 이 흐름엔 체험이 없다
  awaiting_return: ['under_review', 'cancelled'],
  under_review: ['completed', 'awaiting_return'],
  // 검수 통과(= 제출 완료) 이후, 지출부서가 지급을 마치면 관리자가 수동으로 옮긴다.
  // 지급 자체는 시스템 밖에서 이뤄지고 여기엔 사실만 기록된다.
  completed: ['paid'],
  paid: [],
  cancelled: [],
  no_show: [], // 이 흐름엔 노쇼가 없다 (문제 시 매너온도 수동 조정·블랙리스트)
};

// 원고료 지급 체험단·PRO — 체험 흐름과 같고, 검수 통과(completed = 제출 완료) 뒤에
// 기자단과 같은 지급 완료 단계만 붙는다.
const PAID_EXPERIENCE_TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  ...EXPERIENCE_TRANSITIONS,
  completed: ['paid'],
};

function transitions(
  type: CampaignType,
  paysFee: boolean,
): Record<ApplicationStatus, readonly ApplicationStatus[]> {
  if (isPaidArticle(type)) return PUBLISH_TRANSITIONS;
  return paysFee ? PAID_EXPERIENCE_TRANSITIONS : EXPERIENCE_TRANSITIONS;
}

// 더 이상 나아갈 곳이 없는 상태. 체험 흐름은 completed가 끝이지만 발행 흐름은
// 그 뒤에 지급이 남아 있다 — 타입을 모르면 기자단 「지급 완료 처리」 버튼이
// TransitionActions의 조기 return에 걸려 **영원히 렌더되지 않는다**.
const EXPERIENCE_TERMINAL: ReadonlySet<ApplicationStatus> = new Set([
  'rejected',
  'completed',
  'cancelled',
  'no_show',
]);
const PUBLISH_TERMINAL: ReadonlySet<ApplicationStatus> = new Set([
  'rejected',
  'paid',
  'cancelled',
  'no_show',
]);

// 정원을 실제로 차지하는 상태 — 모집현황 게이지는 이 상태의 신청 수를 센다.
// 선정(selected) 시점부터 종료까지 한 자리를 점유하고, 취소·노쇼·거절되면 자리가
// 풀려 게이지에서 빠진다. pending(선정 전)은 포함하지 않는다.
//
// **paid를 빠뜨리면** 마감된 기자단 캠페인이 지급 처리와 동시에 한 자리를 놓아주어
// 모집 중으로 되살아난다. 타입 구분 없는 단일 집합이라 컴파일러가 잡아주지 않는다.
export const SPOT_FILLING_STATUSES: readonly ApplicationStatus[] = [
  'selected',
  'confirmation_review',
  'confirmed',
  'in_progress',
  'awaiting_return',
  'under_review',
  'completed',
  'paid',
];

// 참여 확정이 유효한 상태 — 확정 이후 정상 진행 경로만 포함한다. 취소·노쇼는
// 확정 뒤에 올 수 있지만 확정이 무효가 된 것이므로 제외한다.
// "관리자 확정" 표시 조건이다 (confirmedByAdmin 플래그만 보면 확정이 풀린
// 뒤에도 표시가 남는다).
//
// 기자단은 confirmed를 건너뛰므로 **awaiting_return이 곧 확정 이후**다 — 이미
// 포함돼 있어 그대로 성립한다.
//
// **confirmation_review도 확정 이후다.** 인플루언서는 이미 참여 확정을 눌렀고
// confirmedAt이 찍혔다 — 아직 남은 것은 관리자 검토뿐이다. 여기 넣어야 (1) 중복
// 확정이 막히고 (2) transitionApplicationAction의 entersConfirmation이 승인 전이를
// "확정 진입"으로 오인해 confirmationUpdate를 다시 돌려 제출된 답변을 빈 배열로
// 덮어쓰는 사고가 안 난다.
const CONFIRMED_STATUSES: ReadonlySet<ApplicationStatus> = new Set([
  'confirmation_review',
  'confirmed',
  'in_progress',
  'awaiting_return',
  'under_review',
  'completed',
  'paid',
]);

export function isConfirmedOrLater(status: ApplicationStatus): boolean {
  return CONFIRMED_STATUSES.has(status);
}

// 참여 확정이 착지하는 상태. 인플루언서 자가 확정과 관리자 대행 확정 양쪽이 이
// 답을 공유해야 두 경로가 갈라지지 않는다.
//
// `needsReview`를 **선택이 아니라 필수 인자**로 둔다 — 기본값을 주면 새로 생기는
// 확정 경로가 조용히 검토를 건너뛰고, 그 사고는 아무도 안 본 확정정보로 캠페인이
// 진행된 뒤에야 드러난다. 필수면 컴파일러가 호출부마다 이 결정을 다시 묻는다.
// 판단 자체는 confirmationNeedsReview(application-confirmation.ts)가 한다.
//
// 승인 이후의 착지점을 구할 때도 이 함수를 쓴다 — needsReview=false로 부르면
// 검토를 건너뛴 흐름과 같은 답이 나온다.
export function statusAfterConfirmation(
  type: CampaignType,
  needsReview: boolean,
): ApplicationStatus {
  if (needsReview) return 'confirmation_review';
  return isPaidArticle(type) ? 'awaiting_return' : 'confirmed';
}

export function canTransition(
  from: ApplicationStatus,
  to: ApplicationStatus,
  type: CampaignType,
  paysFee: boolean,
): boolean {
  return transitions(type, paysFee)[from].includes(to);
}

// 이 상태로 **들어오는** 경로가 하나뿐이면 그 출발 상태, 여럿이거나 없으면 null.
// 종료 상태를 되돌릴 때 "스냅샷 없이도 복구 대상을 단정할 수 있는가"의 근거다:
//
//   rejected  — pending에서만 온다 → 유일. 원장도 백필도 필요 없다.
//   cancelled — 여섯 갈래에서 온다 → null. 취소 기록의 before.status만이 근거다.
//
// **전이표에서 파생하는 것이 요점이다.** 'pending'을 하드코딩하면 나중에 표에
// `selected → rejected`가 추가돼도 아무도 눈치채지 못한 채 미선정 철회가 선정 건을
// 검토 대기로 떨어뜨린다. 파생하면 그 순간 null이 되어 철회가 거부된다.
export function soleSourceStatus(
  to: ApplicationStatus,
  type: CampaignType,
): ApplicationStatus | null {
  // 원고료 지급 여부는 보지 않는다 — 두 체험 흐름의 차이는 completed → paid 한 갈래뿐이라
  // 되돌림 대상(rejected·cancelled)으로 들어오는 경로는 같다.
  const table = transitions(type, false);
  const sources = (Object.keys(table) as ApplicationStatus[]).filter((from) =>
    table[from].includes(to),
  );
  return sources.length === 1 ? sources[0] : null;
}

export function nextStatuses(
  from: ApplicationStatus,
  type: CampaignType,
  paysFee: boolean,
): readonly ApplicationStatus[] {
  return transitions(type, paysFee)[from];
}

// 원고료 지급 체험단·PRO는 종착점이 기자단과 같다 — completed 뒤에 지급이 남아 있다.
export function isTerminal(
  status: ApplicationStatus,
  type: CampaignType,
  paysFee: boolean,
): boolean {
  return (isPaidArticle(type) || paysFee ? PUBLISH_TERMINAL : EXPERIENCE_TERMINAL).has(status);
}
