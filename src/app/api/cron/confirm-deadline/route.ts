import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import {
  recordApplicationChange,
  voidPendingScheduleChanges,
} from '@/lib/audit/application-change';
import {
  isConfirmDeadlinePassed,
  mannerScoreDeltaForTransition,
  selfServiceCutoffDate,
} from '@/lib/domain';
import { isCronAuthorized } from '@/lib/http/cron-auth';
import { applyMannerDelta } from '@/lib/manner-score';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// 참여 확정 기한 경과 자동 취소. Vercel Cron(vercel.json)이 매일 00:00 KST에 호출한다
// 호출자는 Authorization: Bearer <CRON_SECRET> 필수(Vercel Cron이 자동으로 붙인다).
//
// 체험 흐름의 검토 대기·선정 건이 이용일 3일 전 23:59까지 확정되지 않으면 취소로
// 옮긴다(운영 결정 2026-10-12). 판정은 isConfirmDeadlinePassed 하나만 쓴다 — 확정
// 버튼·서버 액션과 같은 답이어야 "버튼은 열려 있었는데 취소됐다"가 생기지 않는다.
//
//   검토 대기 → 취소: 감점 없음 (선정하지 않은 것은 운영 쪽 사정이다)
//   선정     → 취소: −5 (진행 단계 취소와 같은 규칙, mannerScoreDeltaForTransition)
//
// 확정정보 검토중(confirmation_review)은 대상이 아니다 — 인플루언서는 이미 확정을
// 눌렀고, 재제출 지연은 자동 처리하지 않기로 했다. 기자단도 대상이 아니다.
//
// **한 건은 한 번만 자동 취소한다.** 관리자가 취소 철회로 되살린 건은 기한이 지나
// 있어도 다시 건드리지 않는다 — 철회는 관리자가 그 건을 직접 맡겠다는 뜻이다.
//
// 알림톡은 보내지 않는다(운영 결정). 마이페이지 「취소/미선정」 탭이 종료 사유를
// 「기한 경과로 자동 취소」로 보여준다(closedReason).
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  const now = new Date();
  // DB에서는 날짜 경계로만 넓게 거르고, 기자단·적용 시작일 판정은 아래 도메인 함수에
  // 맡긴다. 같은 규칙을 Prisma where로 한 번 더 옮겨 적으면 둘이 갈라질 수 있다.
  const candidates = await prisma.application.findMany({
    where: {
      status: { in: ['pending', 'selected'] },
      visitDate: { lt: new Date(selfServiceCutoffDate(now)) },
      changes: { none: { type: 'deadline_cancel' } },
      // 삭제된 캠페인의 지원건은 어디서도 처리 대상이 아니다 — 어드민 목록·알림이 숨기고
      // 지원자 화면도 읽기 전용이다. 여기서만 건드리면 아무도 못 보는 사이 자동 취소와
      // 매너 온도 감점이 들어간다.
      campaign: { is: { deletedAt: null } },
    },
    select: {
      id: true,
      status: true,
      influencerId: true,
      visitDate: true,
      applicantTime: true,
      campaign: { select: { campaignType: true } },
    },
  });

  let cancelled = 0;
  let skipped = 0;
  let failed = 0;

  for (const app of candidates) {
    const visitDate = app.visitDate.toISOString().slice(0, 10);
    if (!isConfirmDeadlinePassed(app.campaign.campaignType, visitDate, now)) {
      skipped++;
      continue;
    }

    try {
      const done = await prisma.$transaction(async (tx) => {
        // 읽은 상태 그대로일 때만 옮긴다. 23:59에 누른 확정이나 방금 관리자가 한
        // 처리와 겹치면 count가 0이 되고 그 건은 건드리지 않는다.
        const { count } = await tx.application.updateMany({
          where: { id: app.id, status: app.status },
          data: { status: 'cancelled' },
        });
        if (count === 0) return false;

        const event = mannerScoreDeltaForTransition(app.status, 'cancelled');
        const applied = await applyMannerDelta(tx, app.influencerId, event?.delta ?? 0);
        await recordApplicationChange(
          {
            applicationId: app.id,
            type: 'deadline_cancel',
            status: 'approved',
            // 취소 철회의 유일한 근거다 — 지원건에는 cancelled만 남는다.
            before: { status: app.status, visitDate, applicantTime: app.applicantTime },
            // 실제 적용분을 남긴다 — clamp에 걸려 깎였으면 철회도 그만큼만 되돌린다.
            mannerDelta: applied !== 0 ? applied : undefined,
          },
          tx,
        );
        // 승인 대기 중이던 일정 변경 요청도 함께 닫는다(예외 없이 취소 — 운영 결정).
        await voidPendingScheduleChanges(app.id, tx);
        return true;
      });
      if (done) cancelled++;
      else skipped++;
    } catch (error) {
      failed++;
      // 개인정보 없이 지원건 id만 남긴다.
      console.error('[cron/confirm-deadline] cancel failed', { applicationId: app.id, error });
    }
  }

  if (cancelled > 0) {
    revalidatePath('/me');
    await revalidateAdminArea();
  }

  return NextResponse.json({ ok: true, cancelled, skipped, failed });
}
