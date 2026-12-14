import type { Block } from '@blocknote/core';
import type { Faq as DbFaq } from '@prisma/client';
import { unstable_cache } from 'next/cache';

import { blockNoteToFullHtml } from '@/lib/blocknote-html';
import {
  FAQ_GUIDE_ETC_LABEL,
  type Faq,
  type FaqCategory,
  type FaqGuideCategory,
  type FaqGuideQuestion,
} from '@/lib/domain';
import { DEFAULT_LOCALE, type Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';
import { prisma } from '@/lib/prisma';

const FAQ_ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

// Resolves per-locale columns to the active locale (vi→en→ko). Display use only;
// admin edit needs the raw per-locale columns (see toFaqEdit in Phase C).
function toDomainFaq(row: DbFaq, locale: Locale): Faq {
  return {
    id: row.id,
    question: pickLocale(locale, { ko: row.questionKo, en: row.questionEn, vi: row.questionVi }),
    answer: pickLocale(locale, { ko: row.answerKo, en: row.answerEn, vi: row.answerVi }),
    sortOrder: row.sortOrder,
    isPublished: row.isPublished,
    categoryId: row.categoryId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getPublishedFaqs(locale: Locale): Promise<Faq[]> {
  const rows = await prisma.faq.findMany({
    where: { isPublished: true },
    orderBy: FAQ_ORDER,
  });
  return rows.map((r) => toDomainFaq(r, locale));
}

// Admin — all FAQs. Displayed in the admin (ko-only) UI.
export async function getAdminFaqs(): Promise<Faq[]> {
  const rows = await prisma.faq.findMany({ orderBy: FAQ_ORDER });
  return rows.map((r) => toDomainFaq(r, DEFAULT_LOCALE));
}

// Admin — all categories with how many FAQs (published or not) point at each.
export async function getAdminFaqCategories(): Promise<FaqCategory[]> {
  const rows = await prisma.faqCategory.findMany({
    orderBy: FAQ_ORDER,
    include: { _count: { select: { faqs: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    sortOrder: r.sortOrder,
    faqCount: r._count.faqs,
  }));
}

// 메인페이지 「캠페인 허브 이용 안내」 위젯 데이터.
//
// - 공개 질문만 담는다. 공개 질문이 하나도 없는 대분류는 빼서 빈 버튼이 안 생긴다.
// - 대분류가 없는 질문은 맨 아래 '기타'로 묶는다(대분류를 지우면 SetNull로 여기 온다).
// - 위젯은 사이트 언어와 관계없이 한국어로 보여 준다(2026-11-30 운영 결정) — 그래서
//   locale 해석 없이 ko 컬럼을 그대로 쓴다.
// - 질문 순서는 고객센터 FAQ 페이지와 같은 sortOrder → createdAt.
async function queryFaqGuide(): Promise<FaqGuideCategory[]> {
  const [categories, faqs] = await Promise.all([
    prisma.faqCategory.findMany({ orderBy: FAQ_ORDER, select: { id: true, name: true } }),
    prisma.faq.findMany({
      where: { isPublished: true },
      orderBy: FAQ_ORDER,
      select: { id: true, questionKo: true, answerKo: true, categoryId: true },
    }),
  ]);

  // BlockNote → HTML is server-only, so answers ship pre-rendered. Each call
  // builds its own editor (see blockNoteToFullHtml); FAQ counts are small.
  const questions = await Promise.all(
    faqs.map(
      async (f): Promise<FaqGuideQuestion & { categoryId: string | null }> => ({
        id: f.id,
        question: f.questionKo,
        answerHtml: Array.isArray(f.answerKo)
          ? await blockNoteToFullHtml(f.answerKo as unknown as Block[])
          : '',
        categoryId: f.categoryId,
      }),
    ),
  );

  const known = new Set(categories.map((c) => c.id));
  const strip = ({ id, question, answerHtml }: FaqGuideQuestion) => ({ id, question, answerHtml });

  const groups: FaqGuideCategory[] = categories.map((c) => ({
    key: c.id,
    name: c.name,
    questions: questions.filter((q) => q.categoryId === c.id).map(strip),
  }));
  groups.push({
    key: 'etc',
    name: FAQ_GUIDE_ETC_LABEL,
    questions: questions
      .filter((q) => q.categoryId === null || !known.has(q.categoryId))
      .map(strip),
  });
  return groups.filter((g) => g.questions.length > 0);
}

// Data Cache tag for the widget payload. Every FAQ / FAQ-category write purges
// it with updateTag (lib/actions/faqs.ts, faq-categories.ts).
export const FAQ_GUIDE_TAG = 'faq-guide';

// The widget's read action is public (no login), so serializing every answer
// to HTML per call would let anyone repeat that work at will. Cache the result
// instead; the 60s revalidate is a safety-net TTL (same as getActiveBanners).
export const getFaqGuide = unstable_cache(queryFaqGuide, ['faq-guide'], {
  revalidate: 60,
  tags: [FAQ_GUIDE_TAG],
});

// Raw per-locale shape for the admin edit form (all three languages, unresolved).
export interface FaqEdit {
  id: string;
  questionKo: string;
  questionEn: string;
  questionVi: string;
  answerKo: unknown;
  answerEn: unknown;
  answerVi: unknown;
  sortOrder: number;
  isPublished: boolean;
  categoryId: string | null;
}

export async function getAdminFaq(id: string): Promise<FaqEdit | null> {
  const row = await prisma.faq.findUnique({ where: { id } });
  if (!row) return null;
  return {
    id: row.id,
    questionKo: row.questionKo,
    questionEn: row.questionEn ?? '',
    questionVi: row.questionVi ?? '',
    answerKo: row.answerKo,
    answerEn: row.answerEn ?? undefined,
    answerVi: row.answerVi ?? undefined,
    sortOrder: row.sortOrder,
    isPublished: row.isPublished,
    categoryId: row.categoryId,
  };
}
