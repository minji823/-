'use server';

import { randomUUID } from 'node:crypto';

import { requireProfile } from '@/lib/auth';
import {
  attachmentPathsFromJson,
  capturePathsFromLinksJson,
  isOwnedStoragePath,
  isSafeStoragePath,
  RETURN_DOCUMENT_LABEL,
  validateReturnDocumentFile,
  type ReturnCapture,
  type ReturnDocument,
  type ReturnDocumentType,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import {
  DOCUMENT_URL_TTL_SECONDS,
  pruneOrphansAndCheckQuota,
  RETURN_DOCUMENT_BUCKET,
  submittedDocumentPaths,
} from '@/lib/storage/return-documents';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

// 기자단 리턴 제출 서류(개인정보활용동의서·신분증 사본·통장 사본·상단 노출 캡쳐).
// 1:1 문의 첨부(inquiries.ts)와 같은 규약을 쓴다 — 비공개 버킷, 경로만 DB에 저장,
// 열람은 권한 확인 후 발급하는 단기 서명 URL로만.

export type UploadReturnCaptureResult =
  | { ok: true; capture: ReturnCapture }
  | { ok: false; error: string };

export type UploadReturnDocumentResult =
  | { ok: true; document: ReturnDocument }
  | { ok: false; error: string };

// 리턴 제출 화면에서 파일을 고르는 즉시 호출된다. 아직 ReturnContent 행이 없는
// 시점이라 소유자 폴더(`{profileId}/…`)에 먼저 올려두고, 제출 시 path만 싣는다.
// 제출을 도중에 그만두면 파일이 남지만, 비공개 버킷이라 열람이 불가능하다.
export async function uploadReturnDocumentAction(
  formData: FormData,
): Promise<UploadReturnDocumentResult> {
  const profile = await requireProfile();

  const file = formData.get('file');
  const docType = formData.get('docType');
  if (typeof docType !== 'string' || !(docType in RETURN_DOCUMENT_LABEL)) {
    return { ok: false, error: '서류 종류가 올바르지 않습니다.' };
  }
  if (!(file instanceof File)) {
    return { ok: false, error: '파일을 선택해주세요.' };
  }
  const stored = await storeUpload(profile.id, file);
  if (!stored.ok) return stored;

  return {
    ok: true,
    document: { ...stored.file, docType: docType as ReturnDocumentType },
  };
}

// 상단 노출 캡쳐 업로드. 서류와 같은 버킷·경로 규칙·용량 제한을 쓰지만 docType이
// 없다 — 캡쳐는 links[i].captures라는 **위치**로 종류가 정해진다. 어느 링크의
// 것인지는 클라이언트가 폼 state에서만 들고 있다가 제출 때 함께 보낸다(업로드
// 시점에는 링크 순서가 아직 바뀔 수 있어 경로에 넣지 않는다).
export async function uploadReturnCaptureAction(
  formData: FormData,
): Promise<UploadReturnCaptureResult> {
  const profile = await requireProfile();

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return { ok: false, error: '파일을 선택해주세요.' };
  }
  const invalid = validateReturnDocumentFile(file);
  if (invalid) return { ok: false, error: invalid };

  const stored = await storeUpload(profile.id, file);
  if (!stored.ok) return stored;
  return { ok: true, capture: stored.file };
}

// 서류·캡쳐가 공유하는 업로드 본체. 상한 검사 → 저장 → 메타데이터.
// (`'use server'` 파일은 async 함수만 export할 수 있지만, export하지 않는 헬퍼는
// 여기 둘 수 있다.)
async function storeUpload(
  profileId: string,
  file: File,
): Promise<{ ok: true; file: ReturnCapture } | { ok: false; error: string }> {
  // 올리기 전에 이 사용자의 고아 객체를 정리하고 보유량 상한을 본다 — 파일을
  // 고르는 즉시 올리는 구조라 작성을 그만두면 참조 없는 객체가 쌓인다.
  const quotaError = await pruneOrphansAndCheckQuota(profileId);
  if (quotaError) return { ok: false, error: quotaError };

  // 원본 파일명은 메타데이터로만 보관한다 — 경로에 그대로 쓰면 한글·공백·경로
  // 구분자가 섞여 들어온다. 소유자 폴더 접두사가 곧 인가 프리미티브다.
  const path = `${profileId}/${randomUUID()}`;
  const supabase = createSupabaseSecretClient();
  const upload = await supabase.storage
    .from(RETURN_DOCUMENT_BUCKET)
    .upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (upload.error) {
    return { ok: false, error: '파일 업로드에 실패했습니다. 잠시 후 다시 시도해주세요.' };
  }

  return { ok: true, file: { path, name: file.name, size: file.size, mimeType: file.type } };
}

export type ReturnDocumentActionResult = { ok: true } | { ok: false; error: string };

// 제출 전에 목록에서 뺀 파일을 실제로 지운다. 남의 폴더 경로를 보내도 접두사
// 검사에서 걸린다.
export async function deleteReturnDocumentAction(
  path: string,
): Promise<ReturnDocumentActionResult> {
  const profile = await requireProfile();

  if (!isOwnedStoragePath(path, profile.id)) {
    return { ok: false, error: '파일을 찾을 수 없습니다.' };
  }

  // 제출 후 수정 불가 — 이미 제출한 서류는 본인도 지울 수 없다. 지울 수 있으면
  // 승인까지 받은 뒤 정산 근거(신분증·통장)를 없앨 수 있고, 관리자 화면에는
  // 열리지 않는 항목만 남는다. 제출 전 목록에서 뺀 파일만 실제로 삭제된다.
  const submitted = await submittedDocumentPaths(profile.id);
  if (submitted.has(path)) {
    return { ok: false, error: '이미 제출한 서류는 삭제할 수 없습니다.' };
  }

  const supabase = createSupabaseSecretClient();
  const { error } = await supabase.storage.from(RETURN_DOCUMENT_BUCKET).remove([path]);
  if (error) {
    return { ok: false, error: '파일 삭제에 실패했습니다.' };
  }
  return { ok: true };
}

export type ReturnDocumentUrlResult = { ok: true; url: string } | { ok: false; error: string };

// 서류를 실제로 열 때 호출한다. 비공개 버킷이라 URL을 저장해 둘 수 없고, 매번
// 본인 또는 admin/brand인지 확인한 뒤 단기 서명 URL을 새로 발급한다.
// applicationId와 path를 함께 받아, path가 정말 그 지원건에 달린 서류인지 대조한다 —
// 그러지 않으면 자기 applicationId에 남의 path를 붙여 열 수 있다.
export async function createReturnDocumentUrlAction(
  applicationId: string,
  path: string,
): Promise<ReturnDocumentUrlResult> {
  const profile = await requireProfile();
  // 저장된 값과 대조하기 전에 경로 모양부터 본다 — `..`가 섞인 경로는 스토리지가 풀어서
  // 남의 파일을 서명한다(isSafeStoragePath). 이미 저장된 값이어도 서명하지 않는다.
  if (!isSafeStoragePath(path)) return { ok: false, error: '파일을 찾을 수 없습니다.' };

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      influencerId: true,
      returnContent: { select: { documents: true, links: true } },
      // 이력에 보관된 과거 제출본도 화면에서 열 수 있어야 한다.
      returnHistory: { select: { documents: true, links: true } },
      campaign: { select: { brandId: true } },
    },
  });
  // 실패 사유를 구분해 알려주지 않는다 — 존재 여부가 새어 나가지 않게 한 문구로 묶는다.
  const notFound = { ok: false as const, error: '파일을 찾을 수 없습니다.' };
  if (!application) return notFound;

  // 본인 · admin · 이 캠페인을 가진 입점사만. 신분증·통장 사본이라 열람 주체를
  // 좁게 둔다.
  const isOwner = application.influencerId === profile.id;
  const isAdmin = profile.role === 'admin';
  const isOwningBrand =
    profile.role === 'brand' &&
    application.campaign.brandId !== null &&
    application.campaign.brandId === profile.id;
  if (!isOwner && !isAdmin && !isOwningBrand) return notFound;

  // 현재 제출 + 이력 전체에서 이 지원건에 실제로 붙어 있는 경로인지 대조한다.
  // 이 확인이 없으면 자기 applicationId에 남의 path를 붙여 열 수 있다.
  // **정산 서류(documents)와 상단 노출 캡쳐(links[].captures) 양쪽**을 봐야 한다 —
  // 캡쳐 쪽을 빼먹으면 화면에는 파일이 보이는데 열리지 않는다.
  const attached = [application.returnContent, ...application.returnHistory].some(
    (row) =>
      row &&
      (attachmentPathsFromJson(row.documents).includes(path) ||
        capturePathsFromLinksJson(row.links).includes(path)),
  );
  if (!attached) return notFound;

  const supabase = createSupabaseSecretClient();
  const { data, error } = await supabase.storage
    .from(RETURN_DOCUMENT_BUCKET)
    .createSignedUrl(path, DOCUMENT_URL_TTL_SECONDS);
  if (error || !data) {
    return { ok: false, error: '파일을 열 수 없습니다. 잠시 후 다시 시도해주세요.' };
  }
  return { ok: true, url: data.signedUrl };
}
