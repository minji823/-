import type { ApplicationStatus, Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';

// 지원건 상태 전이의 **조건부 쓰기**.
//
// 상태를 바꾸는 액션은 모두 "현재 상태를 읽고 → 전이 가능한지 보고 → 쓴다". 예전에는
// 쓰기가 `update({ where: { id } })`라 읽은 뒤 다른 요청이 상태를 바꿔도 그대로
// 덮어썼다. 같은 취소를 두 번 누르면 감점이 두 번 들어가고, 관리자가 취소한 건을 그
// 직전에 화면을 연 리턴 제출이 `under_review`로 되살렸다(2026-11 보안 검토).
//
// 그래서 전이 트랜잭션의 **첫 문장**에서 "아직 읽은 상태 그대로일 때만" 쓴다. 동시에 온
// 두 번째 요청은 Postgres 행 잠금을 기다렸다가 WHERE를 다시 평가해 0건이 되고, 이 함수가
// 던지는 StaleApplicationError로 트랜잭션 전체(감점·원장·부수 쓰기)가 되돌아간다.
// 첫 문장에 두는 이유: 잠금 순서를 "지원건 → 인플루언서(applyMannerDelta)"로 모든
// 전이에서 같게 해 교착을 피하고, 진 쪽이 쓸데없는 쓰기를 하기 전에 빠지게 한다.
//
// 알림톡·예약 카드 같은 외부 부수 효과는 지금처럼 커밋 뒤에만 보낸다 — runTransition이
// false를 돌려주면 호출부는 그 자리에서 빠져나가므로 진 쪽은 아무것도 보내지 않는다.

export class StaleApplicationError extends Error {
  constructor() {
    super('application status changed concurrently');
    this.name = 'StaleApplicationError';
  }
}

// 진 쪽이 받는 문구. 사용자에게는 "누가 먼저 처리했다"만 알리면 된다.
export const STALE_APPLICATION_MESSAGE =
  '다른 곳에서 먼저 처리된 신청입니다. 새로고침한 뒤 다시 확인해주세요.';

// `alsoWhere` — 상태 말고도 읽은 그대로여야 하는 값(예: 확정정보 검토의 하위 상태).
export async function claimApplicationStatus(
  tx: Prisma.TransactionClient,
  applicationId: string,
  expected: ApplicationStatus,
  data: Prisma.ApplicationUpdateManyMutationInput,
  alsoWhere: Omit<Prisma.ApplicationWhereInput, 'id' | 'status'> = {},
): Promise<void> {
  const { count } = await tx.application.updateMany({
    where: { ...alsoWhere, id: applicationId, status: expected },
    data,
  });
  if (count !== 1) throw new StaleApplicationError();
}

// 상태를 바꾸지 않는 쓰기(일정 변경 요청 접수 등)용. 지원건 행을 트랜잭션 끝까지 잠그고,
// 그 사이 상태가 바뀌었으면 claimApplicationStatus처럼 StaleApplicationError를 던진다.
// 잠근 뒤에 다시 읽은 값으로 판정하면 "확인 후 생성" 사이에 다른 요청이 끼지 못한다.
export async function lockApplication(
  tx: Prisma.TransactionClient,
  applicationId: string,
  expected: ApplicationStatus,
): Promise<void> {
  const rows = await tx.$queryRaw<{ status: ApplicationStatus }[]>`
    SELECT status FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE
  `;
  if (rows[0]?.status !== expected) throw new StaleApplicationError();
}

// 전이 트랜잭션을 실행한다. 안에서 claimApplicationStatus가 경합에 졌으면 false.
// 그 밖의 예외는 그대로 던진다.
export async function runTransition<T = void>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await prisma.$transaction(fn) };
  } catch (e) {
    if (e instanceof StaleApplicationError) return { ok: false };
    throw e;
  }
}
