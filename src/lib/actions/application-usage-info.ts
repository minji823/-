'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { sendUsageInfoAlimtalk } from '@/lib/aligo';
import { notify, wasDelivered } from '@/lib/application-notify';
import { canManageCampaign, requireAdminOrBrand } from '@/lib/auth';
import {
  hasUsageInfo,
  isOwnedStoragePath,
  sanitizeStoredFiles,
  showsUsageInfo,
  USAGE_FILE_MAX_COUNT,
  USAGE_NOTE_MAX_LENGTH,
  usageFilePathsFromJson,
  type UsageFile,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import {
  APPLICATION_ATTACHMENT_BUCKET,
  referencedAttachmentPaths,
} from '@/lib/storage/application-attachments';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

import { revalidateAdminArea } from './revalidate';

export type UsageInfoResult = { ok: true } | { ok: false; error: string };

// 확정 이후 관리자·입점사가 인플루언서에게 이용권·바우처와 안내 문구를 전달한다.
//
// 파일 업로드 자체는 uploadApplicationAttachmentAction이 한다(가드·용량·형식·버킷·
// 소유자 폴더가 이미 맞다 — 관리자가 올려도 owner는 지원자다). 이 액션은 그 결과
// 목록과 문구를 지원건에 붙이고, 목록에서 빠진 파일을 스토리지에서 정리하고,
// **최초 전달일 때만** 알림톡을 한 번 보낸다.
//
// updateApplicationContentAssetsAction(콘텐츠 작성용 사진)과 같은 형태다. 다른 점은
// 파일이 공개 URL이 아니라 비공개 버킷 경로라는 것 — 그래서 삭제를 여기서 직접 한다.
export async function updateApplicationUsageInfoAction(input: {
  applicationId: string;
  files: UsageFile[];
  note: string;
}): Promise<UsageInfoResult> {
  const profile = await requireAdminOrBrand();

  // applicationId는 추측 가능하고 Prisma는 슈퍼유저로 RLS를 우회하므로, 이 캠페인을
  // 관리할 권한이 있는지 확인하는 것이 유일한 방어선이다.
  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: {
      id: true,
      influencerId: true,
      status: true,
      usageFiles: true,
      usageInfoNotifiedAt: true,
      campaign: { select: { id: true, brandId: true } },
    },
  });
  if (!application) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, application.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  if (!showsUsageInfo(application.status)) {
    return { ok: false, error: '참여 확정이 완료된 뒤에만 이용 정보를 전달할 수 있습니다.' };
  }

  // 메타데이터는 다시 만든다(sanitizeStoredFile) — 모양이 틀린 원소가 있으면 통째로
  // 거부한다. 관리자 화면이 보낸 목록이라 조용히 버리면 저장 결과가 화면과 어긋난다.
  const files = sanitizeStoredFiles(input.files);
  if (!Array.isArray(input.files) || files.length !== input.files.length) {
    return { ok: false, error: '올바르지 않은 파일이 포함되어 있습니다.' };
  }

  // 폼이 1차로 막지만 서버 액션은 외부에서도 호출될 수 있다.
  if (files.length > USAGE_FILE_MAX_COUNT) {
    return { ok: false, error: `파일은 최대 ${USAGE_FILE_MAX_COUNT}개까지 첨부할 수 있습니다.` };
  }
  const note = input.note.trim();
  if (note.length > USAGE_NOTE_MAX_LENGTH) {
    return { ok: false, error: `안내 문구는 ${USAGE_NOTE_MAX_LENGTH}자 이내로 입력해주세요.` };
  }

  // 소유자 폴더 밖의 경로는 거부한다 — 남의 폴더 경로를 실어 보내면 저장은 되지만
  // 열람 시 서명 URL 발급에서 막혀 "보이는데 안 열리는" 파일이 된다.
  // (경로 규칙 `{지원자프로필id}/{uuid}` — 관리자가 올려도 owner는 지원자다.)
  if (files.some((f) => !isOwnedStoragePath(f.path, application.influencerId))) {
    return { ok: false, error: '올바르지 않은 파일이 포함되어 있습니다.' };
  }
  // **새로 붙이는 파일은 방금 올린, 어디에도 쓰이지 않은 파일이어야 한다.** 접두사 검사만으로는
  // 부족하다 — 신청 답변·확정 정보 첨부(신분증·배송지 서류)도 같은 지원자 폴더에 있다. 그 경로를
  // 이용 정보로 실으면 입점사도 열 수 있는 파일이 되어(createApplicationAttachmentUrlAction) 「확정
  // 정보는 본인·관리자만」(2026-08-14) 결정을 우회하고, 다시 빼고 저장하면 아래 정리가 원본을
  // 지웠다(2026-11 보안 검토). 다른 지원건의 이용권 경로도 같은 이유로 받지 않는다.
  const current = new Set(usageFilePathsFromJson(application.usageFiles));
  const added = files.map((f) => f.path).filter((p) => !current.has(p));
  if (added.length > 0) {
    const referenced = await referencedAttachmentPaths(application.influencerId);
    if (added.some((p) => referenced.has(p))) {
      return { ok: false, error: '올바르지 않은 파일이 포함되어 있습니다.' };
    }
  }

  await prisma.application.update({
    where: { id: application.id },
    data: {
      // Prisma의 InputJsonValue는 인덱스 시그니처를 요구한다 — 다른 JSON 컬럼
      // 쓰기(extraAnswers·links)와 같은 캐스팅.
      usageFiles: files as unknown as Prisma.InputJsonValue,
      usageNote: note || null,
      usageInfoUpdatedAt: new Date(),
    },
  });

  // 목록에서 빠진 파일을 실제로 지운다. **저장 시점에 서버가 한다** — 화면에서 뺄 때
  // 바로 지우면 관리자가 저장하지 않고 창을 닫았을 때 DB가 죽은 경로를 가리킨다.
  // (실패해도 저장은 유효하다. 남는 것은 열람 불가능한 비공개 버킷의 고아 객체뿐이다.)
  // 저장 뒤의 참조를 다시 모아, 다른 곳(답변·다른 지원건)에서 쓰는 경로는 지우지 않는다 —
  // 위 검사 이전에 저장된 건이 남아 있어도 원본이 사라지지 않게 한다.
  const kept = new Set(files.map((f) => f.path));
  const candidates = [...current].filter((p) => !kept.has(p));
  const stillReferenced =
    candidates.length > 0
      ? await referencedAttachmentPaths(application.influencerId)
      : new Set<string>();
  const dropped = candidates.filter((p) => !stillReferenced.has(p));
  if (dropped.length > 0) {
    const supabase = createSupabaseSecretClient();
    const { error } = await supabase.storage.from(APPLICATION_ATTACHMENT_BUCKET).remove(dropped);
    if (error)
      console.error('[usage-info] orphan cleanup failed', { applicationId: application.id });
  }

  // 인플루언서 지원내역 상세에서 바로 받아볼 수 있어야 한다.
  revalidatePath(`/me/applications/${application.id}`);
  await revalidateAdminArea();

  // **최초 전달일 때만 1회.** 오타 수정 같은 재저장마다 다시 보내면 안 된다.
  // 스탬프는 실제로 발송이 나갔을 때만 찍는다 — 카카오 심사 전이라 건너뛴 경우
  // (skipped)를 성공으로 세면 승인 후에 영영 나가지 않는다.
  //
  // 스탬프는 **보내기 전에 조건부로 선점**하고, 나가지 않았으면 되돌린다. 예전에는
  // "null 확인 → 발송 → 기록" 순서라 저장을 두 번 누르면 둘 다 null을 보고 두 번
  // 발송했다(리턴 리마인드 크론과 같은 장치).
  if (application.usageInfoNotifiedAt === null && hasUsageInfo(files, note)) {
    const claimedAt = new Date();
    const { count } = await prisma.application.updateMany({
      where: { id: application.id, usageInfoNotifiedAt: null },
      data: { usageInfoNotifiedAt: claimedAt },
    });
    if (count === 1) {
      const result = await notify(application.id, 'usage-info', (t) =>
        sendUsageInfoAlimtalk({
          receiverPhone: t.receiverPhone,
          influencerName: t.influencerName,
          campaignTitle: t.campaignTitle,
          applicationId: application.id,
        }),
      );
      if (!wasDelivered(result)) {
        await prisma.application.updateMany({
          where: { id: application.id, usageInfoNotifiedAt: claimedAt },
          data: { usageInfoNotifiedAt: null },
        });
      }
    }
  }

  return { ok: true };
}
