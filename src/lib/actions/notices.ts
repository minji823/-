'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { requireAdmin } from '@/lib/auth';
import type { LocalizedBody, LocalizedText } from '@/lib/i18n/config';
import { bodyColumn, optionalText, requiredText } from '@/lib/i18n/localized-columns';
import { prisma } from '@/lib/prisma';

export interface NoticeFormInput {
  title: LocalizedText;
  body: LocalizedBody;
  pinned: boolean;
  isPublished: boolean;
}

export type NoticeActionResult = { ok: true; id: string } | { ok: false; error: string };

function validate(input: NoticeFormInput): string | null {
  if (!input.title.ko.trim()) return '제목(한국어)을 입력해주세요.';
  const ko = input.body.ko;
  if (!ko || !Array.isArray(ko) || (ko as unknown[]).length === 0) {
    return '본문(한국어)을 입력해주세요.';
  }
  return null;
}

function toColumns(input: NoticeFormInput) {
  return {
    titleKo: requiredText(input.title.ko),
    titleEn: optionalText(input.title.en),
    titleVi: optionalText(input.title.vi),
    bodyKo: input.body.ko as Prisma.InputJsonValue,
    bodyEn: bodyColumn(input.body.en),
    bodyVi: bodyColumn(input.body.vi),
    pinned: input.pinned,
    isPublished: input.isPublished,
  };
}

export async function createNoticeAction(input: NoticeFormInput): Promise<NoticeActionResult> {
  await requireAdmin();
  const error = validate(input);
  if (error) return { ok: false, error };

  const created = await prisma.notice.create({ data: toColumns(input) });

  revalidatePath('/support/notices');
  await revalidateAdminArea();
  return { ok: true, id: created.id };
}

export async function updateNoticeAction(
  id: string,
  input: NoticeFormInput,
): Promise<NoticeActionResult> {
  await requireAdmin();
  const error = validate(input);
  if (error) return { ok: false, error };

  await prisma.notice.update({ where: { id }, data: toColumns(input) });

  revalidatePath('/support/notices');
  revalidatePath(`/support/notices/${id}`);
  await revalidateAdminArea();
  return { ok: true, id };
}

export async function deleteNoticeAction(id: string): Promise<NoticeActionResult> {
  await requireAdmin();
  await prisma.notice.delete({ where: { id } });
  revalidatePath('/support/notices');
  // 상세 경로도 함께 비운다 — update 쪽과 같은 범위를 맞춘다.
  //
  // 이 줄이 없어도 삭제된 공지가 서빙되지는 **않는다**. /support/notices/[id]는
  // 동적 라우트(빌드 출력 ƒ)라 매 요청 재조회하고, revalidatePath 없이 DB에서만
  // 지워도 곧바로 404다(prod 서버로 확인). 이 호출이 실제로 비우는 것은 소프트
  // 내비게이션이 쓰는 클라이언트 Router Cache다.
  revalidatePath(`/support/notices/${id}`);
  await revalidateAdminArea();
  return { ok: true, id };
}
