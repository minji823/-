'use server';

import { revalidatePath } from 'next/cache';

import { sendApplicationNoticeAlimtalk } from '@/lib/aligo';
import { notify, wasDelivered } from '@/lib/application-notify';
import { canManageCampaign, requireAdminOrBrand } from '@/lib/auth';
import {
  APPLICATION_NOTICE_BODY_MAX_LENGTH,
  APPLICATION_NOTICE_TITLE_MAX_LENGTH,
  type AdminApplicationNoticeEntry,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';

import { revalidateAdminArea } from './revalidate';

export type ApplicationNoticeResult = { ok: true } | { ok: false; error: string };

// 생성만 결과에 안내 본문을 실어 돌려준다. 어드민 상세 창의 view는 페이지 데이터가
// 아니라 창이 열릴 때 한 번 조회한 스냅샷이라(getApplicationReviewDetailAction),
// revalidate로는 「보낸 안내」 목록이 갱신되지 않는다 — 화면이 직접 이어 붙인다.
export type CreateApplicationNoticeResult =
  | { ok: true; notice: AdminApplicationNoticeEntry }
  | { ok: false; error: string };

// 캠페인 진행 중 발생한 특이사항을 관리자·입점사가 지원자 한 명에게 전달한다.
// 이용 정보 전달(updateApplicationUsageInfoAction)과 같은 형태지만 두 가지가 다르다:
//   1) 지원건 컬럼을 덮어쓰지 않고 원장에 한 행을 쌓는다 — 안내는 여러 번 온다.
//   2) 중복 방지 스탬프도 그 행에 찍는다(지원건 컬럼에 두면 두 번째부터 못 나간다).

// 인플루언서에게 보이는 화면을 전부 되돌린다. 목록은 /me가 그리고 상세는
// /me/applications/[id]다 — 한쪽만 revalidate하면 카드의 안내 줄이 낡은 채로 남는다.
async function revalidateNoticeViews(applicationId: string) {
  revalidatePath(`/me/applications/${applicationId}`);
  revalidatePath('/me');
  await revalidateAdminArea();
}

export async function createApplicationNoticeAction(input: {
  applicationId: string;
  title: string;
  body: string;
}): Promise<CreateApplicationNoticeResult> {
  const profile = await requireAdminOrBrand();

  // applicationId는 추측 가능하고 Prisma는 슈퍼유저로 RLS를 우회하므로, 이 캠페인을
  // 관리할 권한이 있는지 확인하는 것이 유일한 방어선이다.
  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: { id: true, campaign: { select: { brandId: true } } },
  });
  if (!application) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, application.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }

  // **상태 가드를 두지 않는 것은 의도다.** 운영 중 개별 연락이 필요한 순간은 단계를
  // 가리지 않아서(검토 대기 지원자에게 서류를 더 요청하고, 지급 완료 건에 정산 정정을
  // 알린다) 이 액션은 모든 ApplicationStatus에서 열려 있다. 빠뜨린 검사가 아니다 —
  // updateApplicationContentAssetsAction이 같은 이유로 상태를 보지 않는다.

  // 폼이 1차로 막지만 서버 액션은 외부에서도 호출될 수 있다.
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title) return { ok: false, error: '안내 제목을 입력해주세요.' };
  if (!body) return { ok: false, error: '안내 내용을 입력해주세요.' };
  if (title.length > APPLICATION_NOTICE_TITLE_MAX_LENGTH) {
    return {
      ok: false,
      error: `안내 제목은 ${APPLICATION_NOTICE_TITLE_MAX_LENGTH}자 이내로 입력해주세요.`,
    };
  }
  if (body.length > APPLICATION_NOTICE_BODY_MAX_LENGTH) {
    return {
      ok: false,
      error: `안내 내용은 ${APPLICATION_NOTICE_BODY_MAX_LENGTH}자 이내로 입력해주세요.`,
    };
  }

  const notice = await prisma.applicationNotice.create({
    data: {
      applicationId: application.id,
      title,
      body,
      actorId: profile.id,
      actorName: profile.name,
    },
    select: { id: true, createdAt: true },
  });

  await revalidateNoticeViews(application.id);

  // 발송은 저장을 되돌리지 않는다 — 실패해도 안내는 화면에 남고, 「알림톡 미발송」
  // 표시를 보고 운영자가 별도 연락할 수 있다(선정 안내와 같은 방침).
  // 스탬프는 실제로 나갔을 때만 찍는다 — 심사 전이라 건너뛴 것(skipped)을 성공으로
  // 세면 「미발송」 표시가 거짓말이 된다.
  const result = await notify(application.id, 'application-notice', (t) =>
    sendApplicationNoticeAlimtalk({
      receiverPhone: t.receiverPhone,
      influencerName: t.influencerName,
      campaignTitle: t.campaignTitle,
      noticeTitle: title,
      applicationId: application.id,
    }),
  );
  let alimtalkSentAt: Date | undefined;
  if (wasDelivered(result)) {
    alimtalkSentAt = new Date();
    await prisma.applicationNotice.update({
      where: { id: notice.id },
      data: { alimtalkSentAt },
    });
  }

  return {
    ok: true,
    notice: {
      id: notice.id,
      title,
      body,
      actorName: profile.name,
      alimtalkSentAt: alimtalkSentAt?.toISOString(),
      retracted: false,
      at: notice.createdAt.toISOString(),
    },
  };
}

// 오발송 회수. 알림톡은 이미 나갔으므로 되돌리는 것은 화면뿐이지만, 잘못 보낸 안내가
// 지원내역에 남아 있는 것보다는 낫다. 실삭제하지 않는 이유는 무엇을 보냈다가 거두었는지가
// 운영 기록으로 남아야 하기 때문이다 — 삭제된 안내는 어드민 화면에서만 보인다.
export async function deleteApplicationNoticeAction(input: {
  noticeId: string;
}): Promise<ApplicationNoticeResult> {
  const profile = await requireAdminOrBrand();

  const notice = await prisma.applicationNotice.findUnique({
    where: { id: input.noticeId },
    select: {
      id: true,
      applicationId: true,
      deletedAt: true,
      application: { select: { campaign: { select: { brandId: true } } } },
    },
  });
  if (!notice) return { ok: false, error: '안내를 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, notice.application.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  if (notice.deletedAt) return { ok: false, error: '이미 삭제된 안내입니다.' };

  await prisma.applicationNotice.update({
    where: { id: notice.id },
    data: { deletedAt: new Date() },
  });

  await revalidateNoticeViews(notice.applicationId);
  return { ok: true };
}
