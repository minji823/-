'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath, updateTag } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { requireAdmin } from '@/lib/auth';
import type { LocalizedBody, LocalizedText } from '@/lib/i18n/config';
import { bodyColumn, optionalText, requiredText } from '@/lib/i18n/localized-columns';
import { prisma } from '@/lib/prisma';
import { FAQ_GUIDE_TAG } from '@/lib/queries/faqs';
import { isSameIdSet } from '@/lib/reorder';

export interface FaqFormInput {
  question: LocalizedText;
  answer: LocalizedBody;
  isPublished: boolean;
  // 이용 안내 위젯의 대분류. null이면 '기타'.
  categoryId: string | null;
}

export type FaqActionResult = { ok: true; id: string } | { ok: false; error: string };
export type FaqReorderResult = { ok: true } | { ok: false; error: string };

function validate(input: FaqFormInput): string | null {
  if (!input.question.ko.trim()) return '질문(한국어)을 입력해주세요.';
  const ko = input.answer.ko;
  if (!ko || !Array.isArray(ko) || (ko as unknown[]).length === 0) {
    return '답변(한국어)을 입력해주세요.';
  }
  return null;
}

// Maps the localized form input to the per-locale DB columns.
function toColumns(input: FaqFormInput) {
  return {
    questionKo: requiredText(input.question.ko),
    questionEn: optionalText(input.question.en),
    questionVi: optionalText(input.question.vi),
    answerKo: input.answer.ko as Prisma.InputJsonValue,
    answerEn: bodyColumn(input.answer.en),
    answerVi: bodyColumn(input.answer.vi),
    isPublished: input.isPublished,
    categoryId: input.categoryId,
  };
}

// Every FAQ write shows up in three places: the public FAQ page, the main-page
// guide widget (Data Cache, getFaqGuide) and the admin screens.
async function revalidateFaqs() {
  revalidatePath('/support/faq');
  updateTag(FAQ_GUIDE_TAG); // Data Cache: getFaqGuide
  await revalidateAdminArea();
}

// A category deleted in another tab would otherwise surface as a raw FK error.
async function validateCategory(categoryId: string | null): Promise<string | null> {
  if (categoryId === null) return null;
  const exists = await prisma.faqCategory.findUnique({
    where: { id: categoryId },
    select: { id: true },
  });
  return exists ? null : '선택한 대분류를 찾을 수 없습니다. 새로고침 후 다시 선택해주세요.';
}

export async function createFaqAction(input: FaqFormInput): Promise<FaqActionResult> {
  await requireAdmin();
  const error = validate(input) ?? (await validateCategory(input.categoryId));
  if (error) return { ok: false, error };

  // New questions go to the end; order is changed by DnD on the admin list.
  const last = await prisma.faq.aggregate({ _max: { sortOrder: true } });
  const created = await prisma.faq.create({
    data: { ...toColumns(input), sortOrder: (last._max.sortOrder ?? 0) + 1 },
  });

  await revalidateFaqs();
  return { ok: true, id: created.id };
}

export async function updateFaqAction(id: string, input: FaqFormInput): Promise<FaqActionResult> {
  await requireAdmin();
  const error = validate(input) ?? (await validateCategory(input.categoryId));
  if (error) return { ok: false, error };

  await prisma.faq.update({ where: { id }, data: toColumns(input) });

  await revalidateFaqs();
  return { ok: true, id };
}

// Saves the admin list's DnD result: ids is every FAQ in its new order,
// renumbered from 1. Refuses when the list changed in another tab.
export async function reorderFaqsAction(ids: string[]): Promise<FaqReorderResult> {
  await requireAdmin();
  const current = await prisma.faq.findMany({ select: { id: true } });
  if (!isSameIdSet(ids, current)) {
    return { ok: false, error: 'FAQ 목록이 바뀌었습니다. 새로고침 후 다시 시도해주세요.' };
  }
  await prisma.$transaction(
    ids.map((id, i) => prisma.faq.update({ where: { id }, data: { sortOrder: i + 1 } })),
  );
  await revalidateFaqs();
  return { ok: true };
}

export async function deleteFaqAction(id: string): Promise<FaqActionResult> {
  await requireAdmin();
  await prisma.faq.delete({ where: { id } });
  await revalidateFaqs();
  return { ok: true, id };
}
