import { APPLICATION_STATUS_LABEL, applicationFieldConfig } from '@/lib/domain';
import type { ApplicationChangeSnapshot } from '@/lib/domain';
import { PUBLIC_SITE_ORIGIN } from '@/lib/http/public-url';
import { daysUntil, ddayLabel, kstToday } from '@/lib/kst';
import { sendLarkNotice } from '@/lib/lark';
import { prisma } from '@/lib/prisma';

// 확정 이후 본인 취소를 **운영 채널(Lark)** 에 알린다.
//
// 이 사건에는 신호가 하나도 없었다 — 알림톡은 나가지 않고(등록 템플릿의 마지막
// 줄이 "불이익 없음"이라 본인 취소에 쓸 수 없다), 지원 목록의 「취소」 카운트가
// 조용히 1 오르는 것이 전부였다. 자리는 즉시 비는데 관리자가 목록을 훑지 않으면
// 충원 기회를 놓친다. 헤더 🔔이 시스템 안에서 이것을 잡고, 이 알림이 **시스템
// 밖에서** 잡는다.
//
// 사용자에게 가는 통지가 아니다 — 알림톡 발송 목록(features §3.14)과 다른 축이다.

// **취소 사유는 싣지 않는다.** 인플루언서가 자유 입력한 텍스트라 전화번호·계좌번호가
// 섞일 수 있는데, Lark 채널은 앱 밖이고 한 번 나간 메시지는 되돌릴 수 없다
// (CLAUDE.md §개인정보). 마스킹으로 줄일 수는 있어도 자유 텍스트를 완전히 막을 방법은
// 없어서, 아예 내보내지 않고 어드민에서 읽게 한다.
//
// 이 카드에 새 값을 더할 때도 같은 선을 지킨다 — **사람이 쓴 자유 입력과 연락처·
// 이메일·주소는 넣지 않는다.** 여기 실리는 것은 전부 우리가 만든 값이다(캠페인명,
// 이름, 날짜, 상태 라벨).

// best-effort. sendLarkNotice는 예외를 던지지 않지만 **값을 읽는 쿼리는 던질 수
// 있어** 전체를 감싼다 — 알림 실패가 취소를 되돌릴 이유는 없다(notify와 같은 방침).
export async function alertConfirmedCancel(applicationId: string): Promise<void> {
  try {
    const app = await prisma.application.findUnique({
      where: { id: applicationId },
      select: {
        id: true,
        visitDate: true,
        influencer: { select: { name: true } },
        campaign: { select: { id: true, titleKo: true, campaignType: true } },
        changes: {
          where: { type: 'participation_cancel', actorId: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          // reason은 싣지 않으므로 가져오지도 않는다 — 위 주석 참고.
          select: { before: true },
        },
      },
    });
    if (!app) return;

    const change = app.changes[0];
    const before = change?.before as ApplicationChangeSnapshot | null;
    const visitDate = app.visitDate.toISOString().slice(0, 10);
    const dday = daysUntil(visitDate, kstToday());
    // 체험단 `이용일` / 기자단 `발행 가능일`. 두 흐름이 섞인 채널이라 필수다.
    const dateLabel = applicationFieldConfig(app.campaign.campaignType).visitDateShortLabel;

    // **한눈에 읽히도록 짧게.** 채널에서는 카드 하나가 지나가는 자리라, 항목마다
    // 줄을 나누면 스크롤만 길어지고 정작 급한 값(D-day)이 눈에 안 들어온다.
    // 판단에 필요한 것만 한 줄로 붙이고, 나머지는 링크를 타고 본다.
    const meta = [app.influencer.name, `${dateLabel}: ${visitDate} (${ddayLabel(dday)})`];
    // 확정 정보까지 냈는지 리턴 대기였는지에 따라 충원 난이도와 후속 정리가 다르다.
    if (before?.status) meta.push(`${APPLICATION_STATUS_LABEL[before.status]} 중 취소`);

    // 링크 둘은 **가리키는 대상이 다르다** — 캠페인명은 그 캠페인이 무엇인지 보러
    // 가는 곳(어드민 캠페인 상세)이고, 맨 아래는 이 취소 건 하나를 펼치는 곳이다.
    // 공개 /campaigns/[id]가 아니라 어드민 쪽을 쓰는 이유: 이 채널을 읽는 사람은
    // 운영자이고, 저 페이지는 비공개·심사 중·삭제된 캠페인도 열린다.
    //
    // 요청 호스트가 아니라 고정 origin을 쓴다 — 채널에 영구히 남는 링크라 프리뷰
    // 호스트가 박히면 고칠 수 없다(public-url.ts 규약).
    const lines = [
      `**[${app.campaign.titleKo}](${PUBLIC_SITE_ORIGIN}/admin/campaigns/${app.campaign.id}/view)**`,
      meta.join(' | '),
    ];
    // 빈 줄 하나로 띄운다 — 위는 읽는 값이고 아래는 누르는 것이라, 붙어 있으면
    // 링크가 앞 줄의 연장처럼 보인다.
    lines.push('');
    lines.push(
      `[어드민에서 확인하기](${PUBLIC_SITE_ORIGIN}/admin/applications?cancel=post_confirm&application=${app.id})`,
    );

    const res = await sendLarkNotice({
      title: '🚨 확정 이후 취소 발생',
      body: lines.join('\n'),
      // 빨간색 — 자리가 비었다는 신호이고, 이용일이 지나면 충원 자체가 불가능해진다.
      template: 'red',
    });
    // 이름·연락처는 로그에 남기지 않는다(CLAUDE.md §개인정보).
    if (!res.ok) {
      console.error('[lark] 확정 이후 취소 알림 실패', { applicationId, error: res.error });
    }
  } catch (error) {
    console.error('[lark] 확정 이후 취소 알림 예외', { applicationId, error });
  }
}
