import type { Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';

// 취소 철회가 그 취소 기록을 함께 종결시킨다. 철회는 관리자가 방금 한 일이라,
// 「확정 이후 취소」 알림에 남아 있으면 처리를 마친 일이 다시 일감으로 보인다.
//
// **상태가 cancelled를 떠나는 것만으로는 부족하다.** 철회한 뒤 관리자가 그 건을
// 다시 취소로 옮기면(admin_cancel) 지원건은 또 cancelled가 되는데, 옛 본인 취소
// 기록이 미확인인 채 남아 있으면 **관리자가 한 취소가 「확정 이후 본인 취소」로
// 되살아난다.** 여기서 도장을 찍어 그 경로를 막는다.
//
// Server Action이 아니라 평범한 서버 모듈이다 — 트랜잭션 클라이언트를 받아야 해서
// 'use server' 파일에 둘 수 없다(recordApplicationChange와 같은 사정).
export async function ackSelfCancelRecords(
  applicationId: string,
  adminId: string,
  tx: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
  await tx.applicationChange.updateMany({
    where: {
      applicationId,
      type: 'participation_cancel',
      // 본인 취소만. 관리자가 남긴 면제 취소는 애초에 알림에 오르지 않는다.
      actorId: null,
      ackedAt: null,
    },
    data: { ackedAt: new Date(), ackedById: adminId },
  });
}
