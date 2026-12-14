'use server';

import { revalidatePath } from 'next/cache';

import { requireAdmin } from '@/lib/auth';
import {
  INQUIRY_REPLY_MAX_LENGTH,
  INQUIRY_REPLY_TEMPLATE_TITLE_MAX,
  tooLongMessage,
  type InquiryReplyTemplateView,
} from '@/lib/domain';
import { prisma } from '@/lib/prisma';

// 어드민 1:1 문의 답변 템플릿 CRUD. 운영팀 공용이라 작성자와 무관하게 어느
// 관리자든 고치고 지울 수 있다. 불러온 답변은 문의 행에 평문으로 복사될 뿐이라
// 템플릿을 고치거나 지워도 이미 등록된 답변에는 영향이 없다.

export type InquiryReplyTemplateActionResult =
  | { ok: true; template: InquiryReplyTemplateView }
  | { ok: false; error: string };

export interface SaveInquiryReplyTemplateInput {
  // 없으면 새로 만든다.
  id?: string;
  title: string;
  body: string;
}

const TEMPLATE_SELECT = { id: true, title: true, body: true } as const;

// 템플릿 목록은 문의 목록(관리 버튼)과 문의 상세(답변 작성란 메뉴)가 읽는다.
function revalidateTemplates(): void {
  revalidatePath('/admin/inquiries');
  revalidatePath('/admin/inquiries/[id]', 'page');
}

export async function saveInquiryReplyTemplateAction(
  input: SaveInquiryReplyTemplateInput,
): Promise<InquiryReplyTemplateActionResult> {
  const profile = await requireAdmin();

  const title = input.title.trim();
  // 본문은 앞뒤 공백만 걷는다 — 줄바꿈 서식은 답변 그대로 살려야 한다.
  const body = input.body.trim();
  if (!title) return { ok: false, error: '템플릿 제목을 입력해주세요.' };
  if (title.length > INQUIRY_REPLY_TEMPLATE_TITLE_MAX) {
    return {
      ok: false,
      error: `템플릿 제목은 ${INQUIRY_REPLY_TEMPLATE_TITLE_MAX}자 이내로 입력해주세요.`,
    };
  }
  if (!body) return { ok: false, error: '템플릿 내용을 입력해주세요.' };
  // 답변에 그대로 복사되는 본문이라 답변과 같은 상한을 쓴다.
  if (body.length > INQUIRY_REPLY_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('템플릿 내용', INQUIRY_REPLY_MAX_LENGTH) };
  }

  if (input.id) {
    const existing = await prisma.inquiryReplyTemplate.findUnique({
      where: { id: input.id },
      select: { id: true },
    });
    if (!existing) {
      return { ok: false, error: '템플릿을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.' };
    }
    const template = await prisma.inquiryReplyTemplate.update({
      where: { id: input.id },
      data: { title, body, updatedById: profile.id },
      select: TEMPLATE_SELECT,
    });
    revalidateTemplates();
    return { ok: true, template };
  }

  const template = await prisma.inquiryReplyTemplate.create({
    data: { title, body, createdById: profile.id, updatedById: profile.id },
    select: TEMPLATE_SELECT,
  });
  revalidateTemplates();
  return { ok: true, template };
}

export async function deleteInquiryReplyTemplateAction(input: {
  id: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  await requireAdmin();

  // 다른 관리자가 먼저 지운 경우도 결과는 같으므로 성공으로 본다.
  await prisma.inquiryReplyTemplate.deleteMany({ where: { id: input.id } });
  revalidateTemplates();
  return { ok: true, id: input.id };
}
