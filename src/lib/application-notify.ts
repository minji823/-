import { type AligoSendResult } from '@/lib/aligo';
import { alimtalkCampaignTypeLabel } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

// 지원건 하나에 대한 알림톡 발송 배관. 상태를 바꾸는 액션마다 "수신자 값을 읽고 →
// best-effort로 보내고 → 실패는 로그만" 을 똑같이 반복하므로 한 곳에 모은다.
//
// `'use server'` 파일은 async 액션만 export할 수 있어 액션 파일 안에 두면 다른
// 액션 파일에서 import할 수 없다 — 그래서 평범한 서버 모듈로 뺀다
// (application-confirm.ts를 뺀 것과 같은 이유).

// 알림톡 발송에 필요한 값을 한 번에 읽는다. 상태 변경이 커밋된 뒤에 부르므로
// 여기서 읽는 이용일은 이미 반영된 값이다. 전화번호는 로그에 남기지 않는다.
export async function loadAlimtalkTarget(applicationId: string) {
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      visitDate: true,
      applicantTime: true,
      influencer: { select: { name: true, phone: true } },
      // 알림톡 수신자는 국내 인플루언서라 ko 제목을 쓴다.
      // campaignType: 통합 템플릿의 #{캠페인유형}을 채운다(더는 템플릿을 가르지 않는다).
      campaign: { select: { titleKo: true, campaignType: true } },
    },
  });
  if (!app?.influencer.phone) return null;
  const visitDate = app.visitDate.toISOString().slice(0, 10);
  return {
    applicationId,
    receiverPhone: app.influencer.phone,
    influencerName: app.influencer.name,
    campaignTitle: app.campaign.titleKo,
    // 기자단은 시간을 받지 않아 날짜만 나온다 — 그대로 발행 예정일로 쓴다.
    visitDateTime: app.applicantTime ? `${visitDate} ${app.applicantTime}` : visitDate,
    // 통합 템플릿의 #{캠페인유형} 자리. 「체험단」/「기자단」 둘로만 좁혀진다.
    campaignTypeLabel: alimtalkCampaignTypeLabel(app.campaign.campaignType),
  };
}

export type AlimtalkTarget = NonNullable<Awaited<ReturnType<typeof loadAlimtalkTarget>>>;

// 발송은 처리를 되돌리지 않는다 — 실패해도 상태 변경은 유효하고, 운영자가 별도
// 안내할 수 있도록 로그만 남긴다(선정 안내 알림톡과 같은 방침).
//
// 결과를 **돌려준다**(전화번호가 없거나 예외로 끝나면 null). 대부분의 호출부는 이 값을
// 무시하지만, 「최초 1회만 보낸다」를 지키려면 스탬프를 찍기 전에 실제로 나갔는지 알아야
// 한다 — `ok && !skipped`가 그 조건이다. 심사 전이라 건너뛴 것(skipped)을 성공으로
// 세면 승인 후에 영영 발송되지 않는다.
export async function notify(
  applicationId: string,
  label: string,
  send: (t: AlimtalkTarget) => Promise<AligoSendResult>,
): Promise<AligoSendResult | null> {
  try {
    const target = await loadAlimtalkTarget(applicationId);
    if (!target) {
      console.warn('[alimtalk] no phone on profile, skipping', { applicationId, label });
      return null;
    }
    const result = await send(target);
    if (!result.ok)
      console.error('[alimtalk] send failed', { applicationId, label, error: result.error });
    return result;
  } catch (e) {
    console.error('[alimtalk] unexpected error', { applicationId, label, error: e });
    return null;
  }
}

// 「이 발송이 실제로 카카오로 나갔는가」. ok지만 skipped인 경우(템플릿 코드 미설정)를
// 걸러낸다 — 중복 발송 방지 스탬프를 찍어도 되는지의 유일한 판단 근거다.
export function wasDelivered(result: AligoSendResult | null): boolean {
  return result !== null && result.ok && !result.skipped;
}
