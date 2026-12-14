import type { ApplicationChangeStatus, ApplicationChangeType, Prisma } from '@prisma/client';

import type { ApplicationChangeSnapshot } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

// 변경 전/후 스냅샷은 도메인 타입을 그대로 쓴다 — 어드민 이력 타임라인이 같은
// 모양을 읽어야 "무엇이 무엇으로 바뀌었는지"를 단일 포맷으로 렌더할 수 있다.
export type ApplicationSnapshot = ApplicationChangeSnapshot;

export interface RecordApplicationChangeInput {
  applicationId: string;
  type: ApplicationChangeType;
  status: ApplicationChangeStatus;
  before?: ApplicationSnapshot;
  after?: ApplicationSnapshot;
  // 승인·조정으로 실제 확정된 값. 요청값(after)과 다를 수 있다.
  confirmedVisitDate?: string;
  confirmedApplicantTime?: string | null;
  // 인플루언서가 적은 사유 또는 관리자가 적은 이용 불가 사유.
  reason?: string;
  rejectReason?: string;
  // 이력에만 남고 인플루언서에게는 보이지 않는 관리자 메모.
  adminNote?: string;
  penaltyWaived?: boolean;
  // 이 기록으로 **실제 적용된** 매너 온도 변화량(applyMannerDelta의 반환값).
  // 취소 철회가 이 값의 반대를 적용해 정확히 되돌린다 — 종류 이름에서 재계산하면
  // clamp에 걸려 깎였던 만큼을 없던 점수로 만들어 준다. 페널티가 없으면 넘기지 않는다.
  mannerDelta?: number;
  // 이용일 조정(schedule_adjust)에서만 의미가 있다 — true면 인플루언서 요청을
  // 대신 반영한 것이라 일정 변경 1회를 소진한다.
  requestedByInfluencer?: boolean;
  // 관리자 행위일 때만. 본인 행위(수정·취소·요청 접수)는 넘기지 않는다.
  actor?: { id: string; name: string };
}

// 변경 이력을 한 줄 남긴다. 상태 변경과 원자적으로 남겨야 하므로 호출부의
// 트랜잭션 클라이언트를 받을 수 있게 열어둔다 — 이력만 빠지면 1회 제한과
// 알림 뱃지가 동시에 어긋난다.
export async function recordApplicationChange(
  entry: RecordApplicationChangeInput,
  client: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
  await client.applicationChange.create({
    data: {
      applicationId: entry.applicationId,
      type: entry.type,
      status: entry.status,
      before: entry.before as Prisma.InputJsonValue | undefined,
      after: entry.after as Prisma.InputJsonValue | undefined,
      confirmedVisitDate: entry.confirmedVisitDate ? new Date(entry.confirmedVisitDate) : null,
      confirmedApplicantTime: entry.confirmedApplicantTime ?? null,
      reason: entry.reason,
      rejectReason: entry.rejectReason,
      adminNote: entry.adminNote,
      penaltyWaived: entry.penaltyWaived ?? false,
      mannerDelta: entry.mannerDelta ?? null,
      requestedByInfluencer: entry.requestedByInfluencer ?? false,
      actorId: entry.actor?.id,
      actorName: entry.actor?.name,
      actedAt: entry.actor ? new Date() : null,
    },
  });
}

// 지원건이 일정을 손댈 수 없는 상태로 넘어갈 때 남아 있던 일정 변경 요청을 닫는다.
// 닫지 않으면 어드민 알림·필터에 처리할 수 없는 요청이 영원히 남고, 인플루언서
// 카드에도 `일정 변경 요청 중` 뱃지가 계속 붙는다. 상태 변경과 같은 트랜잭션에서
// 돌려야 하므로 클라이언트를 받는다.
export async function voidPendingScheduleChanges(
  applicationId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
  await client.applicationChange.updateMany({
    where: { applicationId, type: 'schedule_change_request', status: 'pending' },
    // 원래 요청 내용(사유·희망 일자)은 그대로 둔다 — 이력에서 무엇이 무효가 됐는지
    // 읽혀야 한다. 바뀌는 건 상태뿐이다.
    data: { status: 'voided' },
  });
}
