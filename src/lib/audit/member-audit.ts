import type { MemberAuditAction, Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';

// 어드민 회원 관리 변경 이력을 남긴다. 매너온도 수동 조정·메모 변경·블랙리스트
// 등록/해제 액션에서 호출. 실패해도 원래 작업엔 영향 없도록 호출부에서 처리.
export async function recordMemberAudit(entry: {
  profileId: string;
  actor: { id: string; name: string };
  action: MemberAuditAction;
  detail?: Prisma.InputJsonValue;
}): Promise<void> {
  await prisma.memberAuditLog.create({
    data: {
      profileId: entry.profileId,
      actorId: entry.actor.id,
      actorName: entry.actor.name,
      action: entry.action,
      detail: entry.detail,
    },
  });
}
