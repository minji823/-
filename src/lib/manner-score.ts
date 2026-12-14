import type { Prisma } from '@prisma/client';

import { clampMannerScore } from '@/lib/domain';

// 매너 온도를 실제로 움직이는 유일한 관문. 델타 계산(무엇이 몇 점인지)은 도메인의
// mannerScoreDeltaForTransition이 하고, 여기서는 그 값을 적용해 **실제로 적용된
// 변화량**을 돌려준다.
//
// 적용량을 돌려주는 이유: clamp(0~100)에 걸려 깎인 만큼은 나중에 되돌릴 수 없다.
// 온도 3에서 진행 단계 취소(-5)를 하면 0이 되고 실제 적용은 -3인데, 취소 철회가
// 종류 이름에서 -5를 재계산해 +5를 주면 없던 2점이 생긴다. 그래서 호출부는 이
// 반환값을 원장(ApplicationChange.mannerDelta)에 남기고, 철회는 그 값의 반대를
// 적용한다.
//
// 인플루언서 행은 첫 신청 때 생기므로 있어야 정상이지만, 없더라도 호출부의 상태
// 전이는 진행시킨다 — 적용량 0을 돌려주고 조용히 넘어간다.
//
// 읽기는 행 잠금(FOR UPDATE)으로 한다. 평범한 SELECT → UPDATE면 같은 인플루언서를
// 두 트랜잭션이 동시에 움직일 때(관리자 둘이 서로 다른 지원건을 처리, 크론과 관리자
// 처리가 겹침 등) 둘 다 같은 옛 값을 읽고 각자 덮어써서 한쪽 변화가 사라진다. 잠금을
// 걸면 뒤 트랜잭션이 앞 트랜잭션 커밋까지 기다렸다가 갱신된 값을 읽는다. 클램프와
// 적용량 계산이 앱 쪽에 있어 UPDATE … SET x = x + d 한 문장 대신 잠금을 택했다.
export async function applyMannerDelta(
  tx: Prisma.TransactionClient,
  influencerId: string,
  delta: number,
): Promise<number> {
  if (delta === 0) return 0;
  const current = await lockMannerScore(tx, influencerId);
  if (current === null) return 0;
  const next = clampMannerScore(current + delta);
  if (next === current) return 0;
  await tx.influencer.update({
    where: { id: influencerId },
    data: { mannerScore: next },
  });
  return next - current;
}

// 인플루언서 행을 트랜잭션 끝까지 잠그고 현재 매너 온도를 읽는다. 행이 없으면 null.
export async function lockMannerScore(
  tx: Prisma.TransactionClient,
  influencerId: string,
): Promise<number | null> {
  const rows = await tx.$queryRaw<{ manner_score: number }[]>`
    SELECT manner_score FROM influencers WHERE id = ${influencerId}::uuid FOR UPDATE
  `;
  return rows[0]?.manner_score ?? null;
}
