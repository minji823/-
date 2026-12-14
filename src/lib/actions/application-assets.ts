'use server';

import { revalidatePath } from 'next/cache';

import { sendContentAssetAlimtalk } from '@/lib/aligo';
import { notify, wasDelivered } from '@/lib/application-notify';
import { canManageCampaign, requireAdminOrBrand } from '@/lib/auth';
import { CONTENT_ASSET_IMAGE_MAX, isPaidArticle } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

import { revalidateAdminArea } from './revalidate';

export type ContentAssetsResult = { ok: true } | { ok: false; error: string };

// 관리자·입점사가 지원건에 콘텐츠 작성용 사진을 붙인다(2026-08-10 회의, 최대 25장).
// 이미지 업로드 자체는 uploadCampaignImageAction이 하고(가드·용량·형식·버킷이 이미
// 맞다), 이 액션은 그 결과 URL 배열을 지원건에 붙이고, **최초 등록일 때만** 알림톡을
// 한 번 보낸다. 배열 순서 = 인플루언서 화면 노출 순서.
//
// 알림 규약은 updateApplicationUsageInfoAction(이용 정보 전달)과 같다 — 사진이 올라온
// 사실을 인플루언서가 마이페이지를 다시 열어봐야만 알 수 있는 문제가 같기 때문이다.
export async function updateApplicationContentAssetsAction(input: {
  applicationId: string;
  urls: string[];
}): Promise<ContentAssetsResult> {
  const profile = await requireAdminOrBrand();

  // applicationId는 추측 가능하고 Prisma는 슈퍼유저로 RLS를 우회하므로, 이 캠페인을
  // 관리할 권한이 있는지 확인하는 것이 유일한 방어선이다.
  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: {
      id: true,
      contentAssetNotifiedAt: true,
      campaign: { select: { id: true, brandId: true, campaignType: true } },
    },
  });
  if (!application) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, application.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  // 수급 자료 전달은 **기자단 전용 업무다**(2026-09-07 확인). 어드민 상세 모달이 이미
  // 체험단 건에는 올릴 자리를 만들지 않지만, 서버 액션은 외부에서도 호출될 수 있다 —
  // 여기서 막지 않으면 체험단 참여자에게 「기자단 수급 자료 전달 안내」가 나간다.
  if (!isPaidArticle(application.campaign.campaignType)) {
    return { ok: false, error: '기자단 캠페인에서만 콘텐츠 작성용 자료를 등록할 수 있습니다.' };
  }

  // 빈 문자열을 버리고 순서는 클라이언트가 보낸 그대로 유지한다(배열 순서 = 노출 순서).
  const urls = input.urls.map((url) => url.trim()).filter(Boolean);
  // 폼이 1차로 막지만 서버 액션은 외부에서도 호출될 수 있다.
  if (urls.length > CONTENT_ASSET_IMAGE_MAX) {
    return {
      ok: false,
      error: `사진은 최대 ${CONTENT_ASSET_IMAGE_MAX}장까지 등록할 수 있습니다.`,
    };
  }

  await prisma.application.update({
    where: { id: application.id },
    data: { contentAssetUrls: urls },
  });

  // 인플루언서 지원내역 상세에서 바로 내려받을 수 있어야 한다.
  revalidatePath(`/me/applications/${application.id}`);
  await revalidateAdminArea();

  // **최초 등록일 때만 1회.** 자료를 더 붙이거나 순서만 바꾼 재저장마다 다시 보내면
  // 안 된다. 스탬프는 실제로 발송이 나갔을 때만 찍는다 — 템플릿 심사 중이라 건너뛴
  // 경우(skipped)를 성공으로 세면 승인 후에 영영 나가지 않는다.
  //
  // 캠페인 타입은 다시 보지 않는다 — 위 가드를 통과한 시점에 기자단 건뿐이고,
  // 등록 템플릿도 기자단 전용 문구다.
  //
  // 스탬프는 **보내기 전에 조건부로 선점**하고, 나가지 않았으면 되돌린다 — 저장을 두 번
  // 누르면 둘 다 null을 보고 두 번 발송하던 경로다(application-usage-info.ts와 같은 장치).
  if (application.contentAssetNotifiedAt === null && urls.length > 0) {
    const claimedAt = new Date();
    const { count } = await prisma.application.updateMany({
      where: { id: application.id, contentAssetNotifiedAt: null },
      data: { contentAssetNotifiedAt: claimedAt },
    });
    if (count === 1) {
      const result = await notify(application.id, 'content-assets', (t) =>
        sendContentAssetAlimtalk({
          receiverPhone: t.receiverPhone,
          influencerName: t.influencerName,
          campaignTitle: t.campaignTitle,
          applicationId: application.id,
        }),
      );
      if (!wasDelivered(result)) {
        await prisma.application.updateMany({
          where: { id: application.id, contentAssetNotifiedAt: claimedAt },
          data: { contentAssetNotifiedAt: null },
        });
      }
    }
  }

  return { ok: true };
}
