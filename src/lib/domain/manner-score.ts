// Restricted field. Exposure rules (CLAUDE.md §3, §7):
//   admin       — full access
//   brand       — only for applicants to that brand's own campaigns
//   influencer  — NEVER, including for themself
//
// Always route reads through toApplicantReviewView; never serialize
// MannerScore directly into public-facing DTOs.

export interface MannerScore {
  influencerId: string;
  score: number;
}

export const MANNER_SCORE_MIN = 0;
export const MANNER_SCORE_MAX = 100;

export function clampMannerScore(score: number): number {
  if (score < MANNER_SCORE_MIN) return MANNER_SCORE_MIN;
  if (score > MANNER_SCORE_MAX) return MANNER_SCORE_MAX;
  return Math.round(score);
}

// Demo-MVP weights. PRD §3-2-D leaves these open ("운영하면서 조정"). We
// pick defensible defaults that produce visible movement in the demo and
// expect them to be tuned with the operations team after the walkthrough.
export interface MannerScoreEvent {
  delta: number;
  reason: string;
}

// Pure rule table — given an application status transition, returns the
// score adjustment to apply, or null if the transition is score-neutral.
// Called from both transitionApplicationAction and the review action.
export function mannerScoreDeltaForTransition(
  from: import('./application').ApplicationStatus,
  to: import('./application').ApplicationStatus,
): MannerScoreEvent | null {
  // 노쇼 — 약속한 일정에 나타나지 않음. 가장 큰 페널티.
  if (to === 'no_show') return { delta: -10, reason: '노쇼' };

  // 임박 취소 — 선정 이후 취소는 운영 비용 발생. pending → cancelled는 본인 의사
  // 변경이라 페널티 없음.
  //
  // awaiting_return이 들어 있는 이유: 기자단은 참여 확정 즉시 리턴 대기가 되므로
  // **그 상태가 곧 확정 이후 구간**이다. 빠뜨리면 기자단 참여 취소만 페널티를
  // 비켜간다. 체험단 쪽 영향은 없다 — 그 흐름에서 awaiting_return은 체험이 끝난
  // 뒤라 셀프 취소도, 어드민 취소 버튼도 그 상태에서는 나오지 않는다.
  //
  // confirmation_review도 확정 이후다 — 인플루언서는 이미 참여 확정을 눌렀고 남은
  // 것은 관리자 검토뿐이라, 여기서 취소하면 confirmed에서 취소한 것과 같다.
  // 재제출 요청 자체는 감점하지 않는다(2026-08-28 결정) — 확정정보 미비는 대체로
  // 안내 부족이나 단순 실수라 페널티 대상으로 보지 않는다.
  if (
    to === 'cancelled' &&
    (from === 'selected' ||
      from === 'confirmation_review' ||
      from === 'confirmed' ||
      from === 'in_progress' ||
      from === 'awaiting_return')
  ) {
    return { delta: -5, reason: '진행 단계 취소' };
  }

  // 리턴 완료 (under_review → completed 경로는 reviewReturnContentAction
  // approve 분기에서 이 함수를 호출하므로 한 곳에 모임).
  if (from === 'under_review' && to === 'completed') {
    return { delta: 3, reason: '리턴 콘텐츠 승인' };
  }

  // 재제출 요청 (under_review → awaiting_return).
  if (from === 'under_review' && to === 'awaiting_return') {
    return { delta: -2, reason: '재제출 요청' };
  }

  return null;
}
