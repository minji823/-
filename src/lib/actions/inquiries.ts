'use server';

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { getTranslations } from 'next-intl/server';
import { revalidatePath } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { sendInquiryReplyAlimtalk } from '@/lib/aligo';
import { requireAdmin, requireOnboarded, requireProfile } from '@/lib/auth';
import {
  INQUIRY_ATTACHMENT_LIMIT,
  INQUIRY_ATTACHMENT_MAX_BYTES,
  INQUIRY_ATTACHMENT_MAX_LABEL,
  INQUIRY_ATTACHMENT_MIME_TYPES,
  INQUIRY_BODY_MAX_LENGTH,
  INQUIRY_CATEGORIES,
  INQUIRY_REPLY_MAX_LENGTH,
  INQUIRY_RESOLUTIONS,
  INQUIRY_TITLE_MAX_LENGTH,
  inquiryResolutionRequiresNote,
  isOwnedStoragePath,
  isSafeStoragePath,
  parseInquiryAttachments,
  REASON_MAX_LENGTH,
  sanitizeStoredFiles,
  tooLongMessage,
  type InquiryAttachment,
  type InquiryCategory,
  type InquiryResolution,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import {
  INQUIRY_ATTACHMENT_BUCKET,
  pruneOrphansAndCheckInquiryQuota,
  submittedInquiryAttachmentPaths,
} from '@/lib/storage/inquiry-attachments';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

const ALLOWED_ATTACHMENT_MIME = new Set(INQUIRY_ATTACHMENT_MIME_TYPES);
// 서명 URL 수명. 화면을 열어둔 채 잠시 뒤 눌러도 살아있을 만큼만 짧게 준다.
const ATTACHMENT_URL_TTL_SECONDS = 60 * 5;

export interface CreateInquiryInput {
  category: InquiryCategory;
  title: string;
  body: string;
  // 마이페이지에서 "1:1 문의하기"로 넘어온 경우의 대상 지원내역. 본인 것이
  // 아니면 무시하고 연결 없이 접수한다 — 문의 자체를 막을 이유는 없다.
  applicationId?: string;
  // 먼저 업로드해 둔 첨부의 메타데이터(uploadInquiryAttachmentAction 반환값).
  // 경로 소유자를 여기서 다시 확인하므로 남의 path를 실어 보내도 붙지 않는다.
  attachments?: InquiryAttachment[];
}

export type InquiryActionResult = { ok: true; id: string } | { ok: false; error: string };

export async function createInquiryAction(input: CreateInquiryInput): Promise<InquiryActionResult> {
  // 가입을 마치지 않은 임시 계정이 문의를 남기면, TTL 수거 때 같이 사라지거나
  // (Inquiry는 author에 Cascade) 그 계정을 존치시켜야 하는 사유가 된다. 문의 전에
  // 온보딩/통합 결정을 끝내게 한다.
  const profile = await requireOnboarded();
  const t = await getTranslations();

  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || !body) {
    return { ok: false, error: t('support.inquiry.errorTitleBodyRequired') };
  }
  // 폼의 maxLength와 같은 값 — 직접 호출로 넘어오는 경우만 여기 걸린다.
  if (title.length > INQUIRY_TITLE_MAX_LENGTH || body.length > INQUIRY_BODY_MAX_LENGTH) {
    return {
      ok: false,
      error: t('support.inquiry.errorTooLong', {
        titleMax: INQUIRY_TITLE_MAX_LENGTH,
        bodyMax: INQUIRY_BODY_MAX_LENGTH,
      }),
    };
  }
  if (!INQUIRY_CATEGORIES.includes(input.category)) {
    return { ok: false, error: t('support.inquiry.errorCategoryReselect') };
  }

  // 남의 신청 id를 붙여 보내도 연결되지 않도록 소유권을 확인한다.
  const applicationId = input.applicationId
    ? ((
        await prisma.application.findFirst({
          where: { id: input.applicationId, influencerId: profile.id },
          select: { id: true },
        })
      )?.id ?? null)
    : null;

  // 클라이언트가 개수를 이미 막지만, 액션을 직접 호출하면 그 제한을 지나칠 수
  // 있다. 소유자 확인도 여기서 한다 — path 접두사가 곧 소유자다.
  // 메타데이터는 다시 만든다(sanitizeStoredFile) — 되돌려 보낸 객체를 그대로 저장하지 않는다.
  const attachments = sanitizeStoredFiles(input.attachments).filter((a) =>
    isOwnedStoragePath(a.path, profile.id),
  );
  if (attachments.length > INQUIRY_ATTACHMENT_LIMIT) {
    return {
      ok: false,
      error: t('support.inquiry.errorAttachmentLimit', { limit: INQUIRY_ATTACHMENT_LIMIT }),
    };
  }

  const created = await prisma.inquiry.create({
    data: {
      authorId: profile.id,
      category: input.category,
      title,
      body,
      applicationId,
      // Prisma의 Json 입력 타입은 인덱스 시그니처를 요구해 우리 인터페이스 배열을
      // 그대로 받지 못한다. 형태는 위에서 이미 걸렀으므로 여기서 좁혀 넘긴다.
      attachments:
        attachments.length > 0 ? (attachments as unknown as Prisma.InputJsonValue) : undefined,
    },
  });

  revalidatePath('/support/inquiry');
  // 헤더 알림은 (admin) 레이아웃에서 조회하므로 페이지 단위 무효화로는 갱신되지
  // 않는다 — 미답변 건수가 늘었다는 걸 운영자가 바로 봐야 한다. 이 한 번이
  // /admin/inquiries와 그 상세까지 함께 덮는다.
  await revalidateAdminArea();
  return { ok: true, id: created.id };
}

export type UploadAttachmentResult =
  | { ok: true; attachment: InquiryAttachment }
  | { ok: false; error: string };

// 문의 작성 창에서 파일을 고르는 즉시 호출된다. 아직 문의가 없는 시점이라
// 소유자 폴더(`{profileId}/…`)에 먼저 올려두고, 제출 시 path만 문의에 싣는다.
// 작성을 도중에 그만두면 파일이 남지만, 비공개 버킷이라 열람이 불가능하고
// 사용자가 개수 제한을 우회할 수도 없다(제출 시 다시 센다).
export async function uploadInquiryAttachmentAction(
  formData: FormData,
): Promise<UploadAttachmentResult> {
  const profile = await requireProfile();
  const t = await getTranslations();

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: t('support.inquiry.errorAttachmentEmpty') };
  }
  if (file.size > INQUIRY_ATTACHMENT_MAX_BYTES) {
    return {
      ok: false,
      error: t('support.inquiry.errorAttachmentTooLarge', { size: INQUIRY_ATTACHMENT_MAX_LABEL }),
    };
  }
  if (!ALLOWED_ATTACHMENT_MIME.has(file.type)) {
    return { ok: false, error: t('support.inquiry.errorAttachmentType') };
  }
  // 올리기 전에 이 사용자의 고아 객체를 정리하고 미제출 보유량을 본다.
  if (!(await pruneOrphansAndCheckInquiryQuota(profile.id))) {
    return { ok: false, error: t('support.inquiry.errorAttachmentQuota') };
  }

  // 원본 파일명은 메타데이터로만 보관한다 — 경로에 그대로 쓰면 한글·공백·경로
  // 구분자가 섞여 들어온다.
  const path = `${profile.id}/${randomUUID()}`;
  const supabase = createSupabaseSecretClient();
  const upload = await supabase.storage
    .from(INQUIRY_ATTACHMENT_BUCKET)
    .upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (upload.error) {
    return { ok: false, error: t('support.inquiry.errorAttachmentUploadFailed') };
  }

  return {
    ok: true,
    attachment: { path, name: file.name, size: file.size, mimeType: file.type },
  };
}

export type AttachmentActionResult = { ok: true } | { ok: false; error: string };

// 제출 전에 목록에서 뺀 파일을 실제로 지운다. 남의 폴더 경로를 보내도 접두사
// 검사에서 걸린다.
export async function deleteInquiryAttachmentAction(path: string): Promise<AttachmentActionResult> {
  const profile = await requireProfile();
  const t = await getTranslations();

  if (!isOwnedStoragePath(path, profile.id)) {
    return { ok: false, error: t('support.inquiry.errorAttachmentNotFound') };
  }
  // 이미 제출한 문의에 달린 첨부는 지울 수 없다 — 접두사만 보면 본인이 제출 후에도
  // 지울 수 있어, 운영자 화면에는 열리지 않는 항목만 남는다(리턴 서류의
  // deleteReturnDocumentAction과 같은 규약). 화면은 제출 전 목록에서 뺀 파일에만
  // 이 액션을 부르므로 여기 걸리는 건 직접 호출뿐이라 문구를 따로 두지 않는다.
  // 고아 정리와 같은 수집기를 쓴다(삭제된 문의 포함).
  if ((await submittedInquiryAttachmentPaths(profile.id)).has(path)) {
    return { ok: false, error: t('support.inquiry.errorAttachmentNotFound') };
  }

  const supabase = createSupabaseSecretClient();
  const { error } = await supabase.storage.from(INQUIRY_ATTACHMENT_BUCKET).remove([path]);
  if (error) {
    return { ok: false, error: t('support.inquiry.errorAttachmentDeleteFailed') };
  }
  return { ok: true };
}

export type AttachmentUrlResult = { ok: true; url: string } | { ok: false; error: string };

// 첨부를 실제로 열 때 호출한다. 비공개 버킷이라 URL을 저장해 둘 수 없고, 매번
// 작성자 본인 또는 admin인지 확인한 뒤 단기 서명 URL을 새로 발급한다.
// inquiryId와 path를 함께 받아, path가 정말 그 문의에 달린 첨부인지 대조한다 —
// 그러지 않으면 admin 아닌 사용자가 자기 문의 id에 남의 path를 붙여 열 수 있다.
export async function createInquiryAttachmentUrlAction(
  inquiryId: string,
  path: string,
): Promise<AttachmentUrlResult> {
  const profile = await requireProfile();
  const t = await getTranslations();
  // 저장된 값과 대조하기 전에 경로 모양부터 본다 — `..`가 섞인 경로는 스토리지가 풀어서
  // 남의 파일을 서명한다(isSafeStoragePath). 이미 저장된 값이어도 서명하지 않는다.
  if (!isSafeStoragePath(path)) {
    return { ok: false, error: t('support.inquiry.errorAttachmentNotFound') };
  }

  const inquiry = await prisma.inquiry.findUnique({
    where: { id: inquiryId },
    select: { authorId: true, attachments: true },
  });
  if (!inquiry) {
    return { ok: false, error: t('support.inquiry.errorAttachmentNotFound') };
  }
  if (inquiry.authorId !== profile.id && profile.role !== 'admin') {
    return { ok: false, error: t('support.inquiry.errorAttachmentNotFound') };
  }
  const attached = parseInquiryAttachments(inquiry.attachments).some((a) => a.path === path);
  if (!attached) {
    return { ok: false, error: t('support.inquiry.errorAttachmentNotFound') };
  }

  const supabase = createSupabaseSecretClient();
  const { data, error } = await supabase.storage
    .from(INQUIRY_ATTACHMENT_BUCKET)
    .createSignedUrl(path, ATTACHMENT_URL_TTL_SECONDS);
  if (error || !data) {
    return { ok: false, error: t('support.inquiry.errorAttachmentUrlFailed') };
  }
  return { ok: true, url: data.signedUrl };
}

// 문의 한 건이 바뀌면 어드민 목록·상세와 사용자 목록·상세가 모두 낡는다.
// 어드민 영역은 layout까지 무효화해야 헤더 🔔 미답변 건수가 다시 계산된다.
async function revalidateInquiry(id: string): Promise<void> {
  revalidatePath('/support/inquiry');
  revalidatePath(`/support/inquiry/${id}`);
  await revalidateAdminArea();
}

// 알림톡 본문에 들어갈 값(제목·접수일)과 수신자 정보.
const CLOSE_NOTIFY_SELECT = {
  id: true,
  title: true,
  createdAt: true,
  author: { select: { name: true, phone: true } },
} as const;

// 문의가 닫혔음을 작성자에게 통보. 실답변과 완료처리
// 모두 사용자 입장에서는 "답변 완료"라 같은 템플릿을 쓴다.
//
// 발송 실패가 저장을 되돌리지는 않는다 — 화면에서는 이미 답변이 보이므로 로그만
// 남긴다(선정 안내와 같은 방침). 로그에 전화번호는 남기지 않는다.
async function notifyInquiryClosed(
  inquiry: {
    id: string;
    title: string;
    createdAt: Date;
    author: { name: string; phone: string | null };
  },
  context: string,
): Promise<void> {
  if (!inquiry.author.phone) {
    console.warn('[alimtalk] no phone on profile, skipping inquiry reply', {
      id: inquiry.id,
      context,
    });
    return;
  }
  try {
    const sent = await sendInquiryReplyAlimtalk({
      receiverPhone: inquiry.author.phone,
      inquirerName: inquiry.author.name,
      inquiryTitle: inquiry.title,
      inquiryId: inquiry.id,
    });
    if (!sent.ok) {
      console.error('[alimtalk] inquiry reply send failed', {
        id: inquiry.id,
        context,
        error: sent.error,
      });
    }
  } catch (e) {
    console.error('[alimtalk] inquiry reply unexpected error', {
      id: inquiry.id,
      context,
      error: e,
    });
  }
}

export interface ReplyInquiryInput {
  id: string;
  replyBody: string;
}

// Admin-only — writes the reply inline on the Inquiry row. Replying again
// after a previous reply overwrites it (operational simplicity).
//
// 완료처리(resolution)로 닫아 둔 건에 실제 답변을 달면 사유를 걷는다 — 둘은
// 상호 배타다. 사유를 남겨 두면 사용자 화면에 "중복 문의" 안내문과 실제 답변이
// 동시에 뜬다.
export async function replyInquiryAction(input: ReplyInquiryInput): Promise<InquiryActionResult> {
  const profile = await requireAdmin();

  const replyBody = input.replyBody.trim();
  if (!replyBody) {
    return { ok: false, error: '답변 내용을 입력해주세요.' };
  }
  if (replyBody.length > INQUIRY_REPLY_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('답변 내용', INQUIRY_REPLY_MAX_LENGTH) };
  }

  const existing = await prisma.inquiry.findUnique({
    where: { id: input.id },
    select: CLOSE_NOTIFY_SELECT,
  });
  if (!existing) return { ok: false, error: '문의를 찾을 수 없습니다.' };

  await prisma.inquiry.update({
    where: { id: input.id },
    data: {
      replyBody,
      repliedAt: new Date(),
      repliedById: profile.id,
      resolution: null,
      resolutionNote: null,
    },
  });

  await notifyInquiryClosed(existing, 'reply');
  await revalidateInquiry(input.id);
  return { ok: true, id: input.id };
}

export interface ResolveInquiryInput {
  id: string;
  resolution: InquiryResolution;
  // 사용자에게 보이는 사유별 고정 안내문 아래에 덧붙는 한두 줄. `other`는 필수.
  note?: string;
}

// Admin-only — 답변 본문 없이 문의를 닫는다. 같은 내용이 중복 접수됐거나
// 카카오톡 등 다른 채널로 이미 답변한 건을 "답변 대기"에 남겨 둘 수 없어서
// 필요하다. 사용자에게는 사유별 고정 안내문(i18n)이 답변 자리에 뜬다.
//
// 삭제와는 **독립된 액션**이다 — 여기서는 어드민 목록에서 치우지 않는다.
export async function resolveInquiryAction(
  input: ResolveInquiryInput,
): Promise<InquiryActionResult> {
  const profile = await requireAdmin();

  if (!INQUIRY_RESOLUTIONS.includes(input.resolution)) {
    return { ok: false, error: '완료처리 사유를 다시 선택해주세요.' };
  }
  const note = input.note?.trim() ?? '';
  if (note.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('완료처리 설명', REASON_MAX_LENGTH) };
  }
  if (inquiryResolutionRequiresNote(input.resolution) && !note) {
    // 고정 안내문만으로는 사용자가 상황을 알 수 없는 사유라 메모를 강제한다.
    return { ok: false, error: '이 사유는 사용자에게 보일 설명을 입력해야 합니다.' };
  }

  const existing = await prisma.inquiry.findUnique({
    where: { id: input.id },
    select: CLOSE_NOTIFY_SELECT,
  });
  if (!existing) return { ok: false, error: '문의를 찾을 수 없습니다.' };

  await prisma.inquiry.update({
    where: { id: input.id },
    data: {
      resolution: input.resolution,
      resolutionNote: note || null,
      // 실답변과 상호 배타 — 답변을 달았던 건을 완료처리로 덮으면 본문을 걷는다.
      replyBody: null,
      repliedAt: new Date(),
      repliedById: profile.id,
    },
  });

  await notifyInquiryClosed(existing, 'resolve');
  await revalidateInquiry(input.id);
  return { ok: true, id: input.id };
}

// Admin-only — 완료처리 취소. 사유를 잘못 골랐거나 오조작한 건을 답변 대기로
// 되돌린다. **실답변이 달린 건에는 쓸 수 없다** — 이미 사용자가 읽은 답변을
// 이 경로로 지우면 답변이 사라진 이유를 아무도 설명할 수 없다.
export async function reopenInquiryAction(input: { id: string }): Promise<InquiryActionResult> {
  await requireAdmin();

  const existing = await prisma.inquiry.findUnique({
    where: { id: input.id },
    select: { id: true, resolution: true },
  });
  if (!existing) return { ok: false, error: '문의를 찾을 수 없습니다.' };
  if (!existing.resolution) {
    return { ok: false, error: '완료처리된 문의가 아닙니다.' };
  }

  await prisma.inquiry.update({
    where: { id: input.id },
    data: {
      resolution: null,
      resolutionNote: null,
      repliedAt: null,
      repliedById: null,
      // 헤더 🔔 「확인완료」도 함께 비운다 — 다시 답변 대기가 된 문의가 옛 확인에
      // 가려지면 영영 알림에 오르지 않는다. 답변을 지우는 자리에서 같이 지운다.
      ackedAt: null,
      ackedById: null,
    },
  });

  await revalidateInquiry(input.id);
  return { ok: true, id: input.id };
}

// Admin-only — 소프트 삭제. **어드민 목록에서만 숨긴다**(사용자 조회는
// deletedAt을 보지 않는다). 알림은 보내지 않는다 — 운영 정리 동작이다.
export async function deleteInquiryAction(input: { id: string }): Promise<InquiryActionResult> {
  const profile = await requireAdmin();

  const existing = await prisma.inquiry.findUnique({
    where: { id: input.id },
    select: { id: true, deletedAt: true },
  });
  if (!existing) return { ok: false, error: '문의를 찾을 수 없습니다.' };
  if (existing.deletedAt) return { ok: false, error: '이미 삭제된 문의입니다.' };

  await prisma.inquiry.update({
    where: { id: input.id },
    data: { deletedAt: new Date(), deletedById: profile.id },
  });

  await revalidateInquiry(input.id);
  return { ok: true, id: input.id };
}

export type BulkDeleteInquiriesResult =
  | { ok: true; deleted: number }
  | { ok: false; error: string };

// 목록에서 체크한 문의를 한 번에 삭제. UUID가 아닌 값은 Postgres uuid 캐스팅을
// 깨뜨리므로 Prisma에 닿기 전에 걸러낸다.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BULK_DELETE_LIMIT = 100;

export async function deleteInquiriesAction(ids: string[]): Promise<BulkDeleteInquiriesResult> {
  const profile = await requireAdmin();

  const targets = [...new Set(ids.filter((id) => UUID_RE.test(id)))];
  if (targets.length === 0) return { ok: false, error: '삭제할 문의를 선택해주세요.' };
  if (targets.length > BULK_DELETE_LIMIT) {
    return { ok: false, error: `한 번에 최대 ${BULK_DELETE_LIMIT}건까지 삭제할 수 있습니다.` };
  }

  // where에 deletedAt: null을 넣어야 count가 실제로 삭제한 건수와 같다 —
  // 이미 삭제된 건을 세면 토스트 숫자가 부풀려진다.
  const { count } = await prisma.inquiry.updateMany({
    where: { id: { in: targets }, deletedAt: null },
    data: { deletedAt: new Date(), deletedById: profile.id },
  });

  revalidatePath('/support/inquiry');
  await revalidateAdminArea();
  return { ok: true, deleted: count };
}

// Admin-only — 소프트 삭제 복구. 실수로 지운 건을 되살린다.
export async function restoreInquiryAction(input: { id: string }): Promise<InquiryActionResult> {
  await requireAdmin();

  const existing = await prisma.inquiry.findUnique({
    where: { id: input.id },
    select: { id: true, deletedAt: true },
  });
  if (!existing) return { ok: false, error: '문의를 찾을 수 없습니다.' };
  if (!existing.deletedAt) return { ok: false, error: '삭제된 문의가 아닙니다.' };

  await prisma.inquiry.update({
    where: { id: input.id },
    data: { deletedAt: null, deletedById: null },
  });

  await revalidateInquiry(input.id);
  return { ok: true, id: input.id };
}
