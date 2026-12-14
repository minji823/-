'use server';

import { randomUUID } from 'node:crypto';

import { canManageCampaign, requireProfile } from '@/lib/auth';
import {
  extraAnswerFilePathsFromJson,
  isOwnedStoragePath,
  isSafeStoragePath,
  usageFilePathsFromJson,
  validateExtraAnswerFile,
  type ExtraAnswerFile,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import {
  APPLICATION_ATTACHMENT_BUCKET,
  ATTACHMENT_URL_TTL_SECONDS,
  checkAttachmentUploadQuota,
  referencedAttachmentPaths,
} from '@/lib/storage/application-attachments';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

// 신청 추가 질문·확정 정보의 파일 첨부(kind === 'file').
//
// 리턴 서류(return-documents.ts)와 같은 규약을 쓰되 **버킷이 다르다** — 그쪽 고아
// 정리가 ReturnContent만 참조원으로 알아서 여기 파일을 24시간 뒤 지운다.
//
// 경로는 **`{ownerProfileId}/{uuid}`**. owner는 언제나 그 지원건의 인플루언서다
// (관리자가 대신 올려도 지원자 폴더에 들어간다). `applications/{id}/` 규칙은 쓸 수
// 없다 — 신청 폼에서 올리는 시점엔 Application 행이 아직 없다. 한 규칙으로 통일해야
// 소유자 접두사 검사가 두 경로에서 같은 뜻을 갖는다.

export type UploadApplicationAttachmentResult =
  | { ok: true; file: ExtraAnswerFile }
  | { ok: false; error: string };

export type ApplicationAttachmentResult = { ok: true } | { ok: false; error: string };

export type ApplicationAttachmentUrlResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

// 파일을 고르는 즉시 호출된다(제출 때 몰아 올리면 bodySizeLimit을 넘는다).
//
// 세 경로가 공유한다:
//   ① 신청 폼      — applicationId 없음. 업로더 본인이 owner.
//   ② 확정 폼·본인 수정 — applicationId 있음, 호출자 = 인플루언서.
//   ③ 관리자 대행  — applicationId 있음, 호출자 = admin/brand. **owner는 지원자**다.
export async function uploadApplicationAttachmentAction(
  formData: FormData,
): Promise<UploadApplicationAttachmentResult> {
  const profile = await requireProfile();

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return { ok: false, error: '파일을 선택해주세요.' };
  }
  // 클라이언트도 같은 함수로 미리 걸러내지만 서버가 1차 방어선이다.
  const invalid = validateExtraAnswerFile(file);
  if (invalid) return { ok: false, error: invalid };

  const owner = await resolveOwner(formData.get('applicationId'), profile);
  if (!owner) return { ok: false, error: '파일을 올릴 수 없습니다.' };
  if (!(await checkAttachmentUploadQuota(owner))) {
    return {
      ok: false,
      error: '오늘 올린 파일이 너무 많습니다. 내일 다시 시도하거나 1:1 문의로 알려주세요.',
    };
  }

  // 원본 파일명은 메타데이터로만 보관한다 — 경로에 그대로 쓰면 한글·공백·경로
  // 구분자가 섞여 들어온다. 소유자 폴더 접두사가 곧 인가 프리미티브다.
  const path = `${owner}/${randomUUID()}`;
  const supabase = createSupabaseSecretClient();
  const upload = await supabase.storage
    .from(APPLICATION_ATTACHMENT_BUCKET)
    .upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (upload.error) {
    return { ok: false, error: '파일 업로드에 실패했습니다. 잠시 후 다시 시도해주세요.' };
  }

  return {
    ok: true,
    file: { path, name: file.name, size: file.size, mimeType: file.type },
  };
}

// 목록에서 뺀 파일을 실제로 지운다.
//
// **이미 어딘가에 저장된 경로는 거부한다** — 저장된 답변이 그 경로를 가리키고 있어
// 지우면 신청서·확정 정보에서 파일이 열리지 않는다(리턴 서류의 "제출 후 수정 불가"와
// 같은 판단). 아직 제출하지 않은 파일만 실제로 지워진다.
export async function deleteApplicationAttachmentAction(
  path: string,
  applicationId?: string,
): Promise<ApplicationAttachmentResult> {
  const profile = await requireProfile();

  const owner = await resolveOwner(applicationId ?? null, profile);
  if (!owner || !isOwnedStoragePath(path, owner)) {
    return { ok: false, error: '파일을 찾을 수 없습니다.' };
  }

  const referenced = await referencedAttachmentPaths(owner);
  if (referenced.has(path)) {
    return { ok: false, error: '이미 제출한 첨부는 삭제할 수 없습니다.' };
  }

  const supabase = createSupabaseSecretClient();
  const { error } = await supabase.storage.from(APPLICATION_ATTACHMENT_BUCKET).remove([path]);
  if (error) return { ok: false, error: '파일 삭제에 실패했습니다.' };
  return { ok: true };
}

// 열람용 5분 서명 URL. 비공개 버킷이라 이 경로 외에는 열 방법이 없다.
export async function createApplicationAttachmentUrlAction(
  applicationId: string,
  path: string,
): Promise<ApplicationAttachmentUrlResult> {
  const profile = await requireProfile();
  // 저장된 값과 대조하기 전에 경로 모양부터 본다 — `..`가 섞인 경로는 스토리지가 풀어서
  // 남의 파일을 서명한다(isSafeStoragePath). 이미 저장된 값이어도 서명하지 않는다.
  if (!isSafeStoragePath(path)) return { ok: false, error: '파일을 찾을 수 없습니다.' };

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      influencerId: true,
      extraAnswers: true,
      confirmationAnswers: true,
      usageFiles: true,
      campaign: { select: { id: true, brandId: true } },
    },
  });
  // 실패 사유를 구분해 알려주지 않는다 — 존재 여부가 새어 나가지 않게 한 문구로 묶는다.
  const notFound = { ok: false as const, error: '파일을 찾을 수 없습니다.' };
  if (!application) return notFound;

  // 이 지원건에 실제로 붙어 있는 경로인지 대조한다. 이 확인이 없으면 자기
  // applicationId에 남의 path를 붙여 열 수 있다.
  // **세 컬럼을 다 봐야 한다** — 하나를 빼먹으면 화면엔 보이는데 안 열린다.
  const isAnswerFile =
    extraAnswerFilePathsFromJson(application.extraAnswers).includes(path) ||
    extraAnswerFilePathsFromJson(application.confirmationAnswers).includes(path);
  const isUsageFile = usageFilePathsFromJson(application.usageFiles).includes(path);
  if (!isAnswerFile && !isUsageFile) return notFound;

  // 열람 주체는 **파일의 출처에 따라 다르다.**
  //   · 신청·확정 답변 — 본인 · admin만. 리턴 정산 서류는 해당 캠페인 입점사까지 열 수
  //     있지만, 확정 정보에는 배송지·신분증이 올 수 있어 더 좁게 둔다(2026-08-14 결정).
  //   · 이용 정보     — 거기에 **해당 캠페인 입점사**까지. 입점사가 직접 올려 전달한
  //     이용권을 정작 본인이 다시 못 여는 것은 앞뒤가 맞지 않는다. 인플루언서가 낸
  //     정보가 아니라 입점사가 발급한 문서라 위 결정의 취지에도 걸리지 않는다.
  const isOwner = application.influencerId === profile.id;
  // 답변 파일이기도 한 경로는 이용 정보 목록에 올라 있어도 입점사에게 열지 않는다 — 저장 쪽
  // (updateApplicationUsageInfoAction)이 막지만, 그 검사 이전에 저장된 건이 남아 있을 수 있다.
  const canRead =
    isOwner ||
    profile.role === 'admin' ||
    (isUsageFile && !isAnswerFile && canManageCampaign(profile, application.campaign));
  if (!canRead) return notFound;

  const supabase = createSupabaseSecretClient();
  const { data, error } = await supabase.storage
    .from(APPLICATION_ATTACHMENT_BUCKET)
    .createSignedUrl(path, ATTACHMENT_URL_TTL_SECONDS);
  if (error || !data) return { ok: false, error: '파일을 여는 데 실패했습니다.' };
  return { ok: true, url: data.signedUrl };
}

// 파일이 들어갈 폴더의 주인을 정한다. 지원건이 없으면(신청 폼) 업로더 본인이고,
// 있으면 그 지원건의 인플루언서다 — 관리자가 대신 올려도 지원자 폴더에 들어가야
// 나중에 소유자 접두사 검사가 일관되게 통과한다.
async function resolveOwner(
  applicationId: FormDataEntryValue | string | null,
  profile: Awaited<ReturnType<typeof requireProfile>>,
): Promise<string | null> {
  if (typeof applicationId !== 'string' || applicationId === '') {
    // 신청 폼 — 아직 지원건이 없다. 인플루언서 본인만 올릴 수 있다.
    return profile.role === 'influencer' ? profile.id : null;
  }
  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { influencerId: true, campaign: { select: { brandId: true } } },
  });
  if (!application) return null;
  if (application.influencerId === profile.id) return application.influencerId;
  return canManageCampaign(profile, application.campaign) ? application.influencerId : null;
}
