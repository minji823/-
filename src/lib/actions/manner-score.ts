'use server';

import { revalidatePath } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { recordMemberAudit } from '@/lib/audit/member-audit';
import { requireAdmin } from '@/lib/auth';
import {
  clampMannerScore,
  MANNER_SCORE_MAX,
  MANNER_SCORE_MIN,
  REASON_MAX_LENGTH,
  tooLongMessage,
} from '@/lib/domain';
import { lockMannerScore } from '@/lib/manner-score';
import { prisma } from '@/lib/prisma';

export interface AdjustMannerScoreInput {
  influencerId: string;
  newScore: number;
  reason: string;
}

export type AdjustMannerScoreResult = { ok: true } | { ok: false; error: string };

// Admin override on top of the auto-calculated manner score (see
// mannerScoreDeltaForTransition). The reason is required and logged
// server-side; we don't persist an audit row at the demo MVP stage,
// but server logs preserve the trace for review.
export async function adjustMannerScoreAction(
  input: AdjustMannerScoreInput,
): Promise<AdjustMannerScoreResult> {
  const profile = await requireAdmin();

  const reason = input.reason.trim();
  if (!reason) {
    return { ok: false, error: '조정 사유를 입력해주세요.' };
  }
  if (reason.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('조정 사유', REASON_MAX_LENGTH) };
  }

  if (!Number.isFinite(input.newScore)) {
    return { ok: false, error: '유효한 점수를 입력해주세요.' };
  }
  if (input.newScore < MANNER_SCORE_MIN || input.newScore > MANNER_SCORE_MAX) {
    return {
      ok: false,
      error: `점수는 ${MANNER_SCORE_MIN}~${MANNER_SCORE_MAX} 사이여야 합니다.`,
    };
  }

  const nextScore = clampMannerScore(input.newScore);

  // 절대값 지정이라 덮어쓰기 자체가 의도지만, 감사 기록의 "변경 전" 값은 실제로
  // 덮어쓴 값이어야 한다. 행을 잠그고 읽어 그 사이 끼어든 자동 증감이 from에
  // 빠지지 않게 한다(lib/manner-score.ts).
  const previousScore = await prisma.$transaction(async (tx) => {
    const current = await lockMannerScore(tx, input.influencerId);
    if (current === null) return null;
    await tx.influencer.update({
      where: { id: input.influencerId },
      data: { mannerScore: nextScore },
    });
    return current;
  });
  if (previousScore === null) {
    return { ok: false, error: '인플루언서를 찾을 수 없습니다.' };
  }

  // 변경 이력 기록 (어드민 회원관리 상세에서 확인). influencer.id === profile.id.
  await recordMemberAudit({
    profileId: input.influencerId,
    actor: { id: profile.id, name: profile.name },
    action: 'manner_score_adjust',
    detail: { from: previousScore, to: nextScore, reason },
  }).catch((e) =>
    // detail에 reason(관리자 자유 입력)이 실려 있어 에러 객체를 통째로 찍으면
    // 그 문자열이 로그로 새어 나올 수 있다 — 종류만 남긴다.
    console.error('[manner-score] audit log failed', {
      profileId: input.influencerId,
      kind: e instanceof Error ? e.name : 'unknown',
    }),
  );

  // reason은 싣지 않는다 — 자유 입력이라 "010-… 로 연락 안 됨" 같은 연락처가 적히는
  // 자리다. 사유는 바로 위 recordMemberAudit의 detail에 남으므로 추적성 손실은 없다.
  console.info(
    `[manner-score] admin=${profile.id} adjusted influencer=${input.influencerId} ${previousScore}→${nextScore}`,
  );

  // Could affect any campaign whose applicants list shows this influencer.
  // Revalidate at the layout level so all admin/brand applicant views refresh.
  await revalidateAdminArea();
  revalidatePath('/brand', 'layout');
  return { ok: true };
}
