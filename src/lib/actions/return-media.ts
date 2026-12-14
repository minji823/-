'use server';

import { randomUUID } from 'node:crypto';

import { requireProfile } from '@/lib/auth';
import {
  attachmentPathsFromJson,
  isOwnedStoragePath,
  isSafeStoragePath,
  validateReturnMediaImage,
  validateReturnMediaVideo,
  type ReturnMedia,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import {
  MEDIA_URL_TTL_SECONDS,
  pruneOrphansAndCheckMediaQuota,
  RETURN_MEDIA_BUCKET,
  submittedMediaPaths,
} from '@/lib/storage/return-media';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

// 체험 사진·영상 업로드/열람. 정산 서류(return-documents.ts)와 규약이 하나만 다르다:
// **파일 바이트가 이 서버를 지나지 않는다.**
//
// 영상이 50MB까지 올 수 있어 Server Action으로는 받을 수 없다 — next.config.ts의
// serverActions.bodySizeLimit이 11MB이고, 그 값은 캠페인 이미지(10MB)에 맞춰 잡힌
// 것이라 영상 때문에 올릴 수 없다(올리면 모든 액션의 요청 상한이 함께 느슨해진다).
// 그래서 여기서는 **업로드용 서명 URL만 발급**하고 브라우저가 Supabase로 직접 올린다.
// 레포에서 이 방식을 쓰는 첫 경로다.

export type CreateReturnMediaUploadUrlResult =
  | { ok: true; uploadUrl: string; media: ReturnMedia }
  | { ok: false; error: string };

// 파일을 고르는 즉시 호출된다. 아직 ReturnContent 행이 없는 시점이라 소유자
// 폴더(`{profileId}/…`)에 먼저 올려두고, 제출 시 path만 싣는다. 제출을 도중에
// 그만두면 파일이 남지만 비공개 버킷이라 열람이 불가능하고, 24시간 뒤 고아로 정리된다.
//
// kind는 **어느 칸에서 올렸는지**다. 이 값으로 검증을 갈라야 사진 칸에 영상을 실어
// 보내는 것을 막을 수 있다(<input accept>는 우회 가능하다).
export async function createReturnMediaUploadUrlAction(input: {
  name: string;
  type: string;
  size: number;
  kind: 'image' | 'video';
}): Promise<CreateReturnMediaUploadUrlResult> {
  const profile = await requireProfile();

  // 사진·영상을 낼 자리가 있는 사람에게만 URL을 준다 — 체험단 계열(returnMediaAllowed)
  // 지원건이 리턴 대기(첫 제출·재제출)거나 리턴 검수 중(검수 전 수정)일 때. 예전에는
  // 로그인만 하면 누구나 50MB짜리 업로드 URL을 받을 수 있었다.
  const eligible = await prisma.application.count({
    where: {
      influencerId: profile.id,
      status: { in: ['awaiting_return', 'under_review'] },
      campaign: { campaignType: { not: 'paid_article' } },
    },
  });
  if (eligible === 0) {
    return { ok: false, error: '체험 사진·영상을 제출할 수 있는 신청이 없습니다.' };
  }

  const invalid =
    input.kind === 'video'
      ? validateReturnMediaVideo({ size: input.size, type: input.type })
      : validateReturnMediaImage({ size: input.size, type: input.type });
  if (invalid) return { ok: false, error: invalid };

  // 올리기 **전에** 상한을 본다 — 다 올린 뒤 거부하면 현지 모바일 회선에서 그 시간이
  // 통째로 낭비된다. 같은 호출에서 이 사용자의 고아 객체도 정리한다.
  const quotaError = await pruneOrphansAndCheckMediaQuota(profile.id, input.size);
  if (quotaError) return { ok: false, error: quotaError };

  // 원본 파일명은 메타데이터로만 보관한다 — 경로에 그대로 쓰면 한글·공백·경로
  // 구분자가 섞여 들어온다. 소유자 폴더 접두사가 곧 인가 프리미티브다.
  const path = `${profile.id}/${randomUUID()}`;
  const supabase = createSupabaseSecretClient();
  const { data, error } = await supabase.storage
    .from(RETURN_MEDIA_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    return { ok: false, error: '업로드를 시작하지 못했습니다. 잠시 후 다시 시도해주세요.' };
  }

  return {
    ok: true,
    uploadUrl: data.signedUrl,
    media: { path, name: input.name, size: input.size, mimeType: input.type },
  };
}

export type ReturnMediaActionResult = { ok: true } | { ok: false; error: string };

// 제출 전에 목록에서 뺀 파일을 실제로 지운다. 남의 폴더 경로를 보내도 접두사 검사에서
// 걸린다. 제출 후 수정 불가는 정산 서류와 같은 정책이다 — 승인까지 받은 뒤 증빙을
// 없앨 수 있으면 관리자 화면에 열리지 않는 항목만 남는다.
export async function deleteReturnMediaAction(path: string): Promise<ReturnMediaActionResult> {
  const profile = await requireProfile();

  if (!isOwnedStoragePath(path, profile.id)) {
    return { ok: false, error: '파일을 찾을 수 없습니다.' };
  }

  const submitted = await submittedMediaPaths(profile.id);
  if (submitted.has(path)) {
    return { ok: false, error: '이미 제출한 파일은 삭제할 수 없습니다.' };
  }

  const supabase = createSupabaseSecretClient();
  const { error } = await supabase.storage.from(RETURN_MEDIA_BUCKET).remove([path]);
  if (error) {
    return { ok: false, error: '파일 삭제에 실패했습니다.' };
  }
  return { ok: true };
}

export type ReturnMediaUrlsResult =
  | { ok: true; urls: Record<string, string> }
  | { ok: false; error: string };

// 사진·영상을 화면에 그릴 때 호출한다. 비공개 버킷이라 URL을 저장해 둘 수 없고, 매번
// 권한을 확인한 뒤 단기 서명 URL을 새로 발급한다.
//
// **일괄 발급이다.** 정산 서류는 눌러서 한 건씩 여는 목록이라 건당 발급이면 됐지만,
// 여기는 마운트하자마자 최대 20개(사진 10 + 영상 10)를 한 번에 그린다 — 건당
// 왕복하면 그리드가 뜨는 데 스무 번의 라운드트립이 걸린다.
//
// applicationId와 paths를 함께 받아, 그 경로들이 정말 이 지원건에 달린 것인지
// 대조한다. 그러지 않으면 자기 applicationId에 남의 path를 붙여 열 수 있다.
export async function createReturnMediaUrlsAction(
  applicationId: string,
  paths: string[],
): Promise<ReturnMediaUrlsResult> {
  const profile = await requireProfile();

  if (paths.length === 0) return { ok: true, urls: {} };
  // 저장된 값과 대조하기 전에 경로 모양부터 본다 — `..`가 섞인 경로는 스토리지가 풀어서
  // 남의 파일을 서명한다(isSafeStoragePath). 이미 저장된 값이어도 서명하지 않는다.
  if (!paths.every(isSafeStoragePath)) return { ok: false, error: '파일을 찾을 수 없습니다.' };

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: {
      influencerId: true,
      returnContent: { select: { media: true } },
      // 이력에 보관된 과거 제출본도 화면에서 열 수 있어야 한다.
      returnHistory: { select: { media: true } },
      campaign: { select: { brandId: true } },
    },
  });
  // 실패 사유를 구분해 알려주지 않는다 — 존재 여부가 새어 나가지 않게 한 문구로 묶는다.
  const notFound = { ok: false as const, error: '파일을 찾을 수 없습니다.' };
  if (!application) return notFound;

  // 본인 · admin · 이 캠페인을 가진 입점사만.
  const isOwner = application.influencerId === profile.id;
  const isAdmin = profile.role === 'admin';
  const isOwningBrand =
    profile.role === 'brand' &&
    application.campaign.brandId !== null &&
    application.campaign.brandId === profile.id;
  if (!isOwner && !isAdmin && !isOwningBrand) return notFound;

  // 현재 제출 + 이력 전체에서 이 지원건에 실제로 붙어 있는 경로 집합.
  const attached = new Set<string>();
  for (const row of [application.returnContent, ...application.returnHistory]) {
    if (!row) continue;
    for (const p of attachmentPathsFromJson(row.media)) attached.add(p);
  }
  // 하나라도 남의 것이 섞여 있으면 통째로 거절한다 — 골라내서 나머지를 내주면
  // 어느 경로가 유효한지 알려주는 신탁이 된다.
  if (paths.some((p) => !attached.has(p))) return notFound;

  const supabase = createSupabaseSecretClient();
  const { data, error } = await supabase.storage
    .from(RETURN_MEDIA_BUCKET)
    .createSignedUrls(paths, MEDIA_URL_TTL_SECONDS);
  if (error || !data) {
    return { ok: false, error: '파일을 열 수 없습니다. 잠시 후 다시 시도해주세요.' };
  }

  // 일부 경로만 실패할 수 있다(항목별 error). 실패한 것은 빼고 나머지를 돌려준다 —
  // 한 장이 깨졌다고 그리드 전체를 비우는 편이 더 나쁘다.
  const urls: Record<string, string> = {};
  for (const item of data) {
    if (item.signedUrl && item.path) urls[item.path] = item.signedUrl;
  }
  return { ok: true, urls };
}
