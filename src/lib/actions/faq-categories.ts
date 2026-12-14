'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath, updateTag } from 'next/cache';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { requireAdmin } from '@/lib/auth';
import { DEFAULT_FAQ_CATEGORY_NAMES, FAQ_GUIDE_ETC_LABEL } from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import { FAQ_GUIDE_TAG } from '@/lib/queries/faqs';
import { isSameIdSet } from '@/lib/reorder';

// FAQ 대분류(메인페이지 이용 안내 위젯) CRUD. 어드민 /admin/faqs 상단에서 쓴다.
// 순서는 DnD로만 바꾼다(reorderFaqCategoriesAction) — 새 대분류는 맨 끝에 붙는다.

export type FaqCategoryActionResult = { ok: true } | { ok: false; error: string };

const NAME_MAX = 30;
const DUPLICATE_NAME = '같은 이름의 대분류가 이미 있습니다.';

async function validateName(rawName: string, selfId?: string): Promise<string | null> {
  const name = rawName.trim();
  if (!name) return '대분류 이름을 입력해주세요.';
  if (name.length > NAME_MAX) return `대분류 이름은 ${NAME_MAX}자 이내로 입력해주세요.`;
  // '기타'는 대분류 없는 질문을 묶는 자리라, 같은 이름이 둘 보이지 않게 막는다.
  if (name === FAQ_GUIDE_ETC_LABEL) {
    return `'${FAQ_GUIDE_ETC_LABEL}'는 대분류를 정하지 않은 질문을 묶는 이름이라 쓸 수 없습니다.`;
  }
  const dup = await prisma.faqCategory.findFirst({
    where: { name, ...(selfId ? { NOT: { id: selfId } } : {}) },
    select: { id: true },
  });
  if (dup) return DUPLICATE_NAME;
  return null;
}

async function revalidate() {
  // The public FAQ page doesn't show categories, but its rows change category
  // on delete (SetNull) — keep it in step with the admin screens anyway.
  revalidatePath('/support/faq');
  updateTag(FAQ_GUIDE_TAG); // Data Cache: getFaqGuide
  await revalidateAdminArea();
}

// validateName's duplicate check runs before the write, so two admins saving
// the same name at once both pass it — the unique index on name catches that.
function isDuplicateName(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export async function createFaqCategoryAction(name: string): Promise<FaqCategoryActionResult> {
  await requireAdmin();
  const error = await validateName(name);
  if (error) return { ok: false, error };
  const last = await prisma.faqCategory.aggregate({ _max: { sortOrder: true } });
  try {
    await prisma.faqCategory.create({
      data: { name: name.trim(), sortOrder: (last._max.sortOrder ?? 0) + 1 },
    });
  } catch (err) {
    if (isDuplicateName(err)) return { ok: false, error: DUPLICATE_NAME };
    throw err;
  }
  await revalidate();
  return { ok: true };
}

export async function renameFaqCategoryAction(
  id: string,
  name: string,
): Promise<FaqCategoryActionResult> {
  await requireAdmin();
  const error = await validateName(name, id);
  if (error) return { ok: false, error };
  let count: number;
  try {
    ({ count } = await prisma.faqCategory.updateMany({
      where: { id },
      data: { name: name.trim() },
    }));
  } catch (err) {
    if (isDuplicateName(err)) return { ok: false, error: DUPLICATE_NAME };
    throw err;
  }
  if (count === 0) return { ok: false, error: '대분류를 찾을 수 없습니다.' };
  await revalidate();
  return { ok: true };
}

// DnD 결과를 그대로 저장한다. ids는 대분류 전체의 새 순서이고, 1부터 다시 매긴다.
export async function reorderFaqCategoriesAction(ids: string[]): Promise<FaqCategoryActionResult> {
  await requireAdmin();
  const current = await prisma.faqCategory.findMany({ select: { id: true } });
  if (!isSameIdSet(ids, current)) {
    return { ok: false, error: '대분류 목록이 바뀌었습니다. 새로고침 후 다시 시도해주세요.' };
  }
  await prisma.$transaction(
    ids.map((id, i) => prisma.faqCategory.update({ where: { id }, data: { sortOrder: i + 1 } })),
  );
  await revalidate();
  return { ok: true };
}

// 대분류만 지운다. 묶여 있던 질문은 FK onDelete: SetNull로 남아 '기타'로 돌아간다.
export async function deleteFaqCategoryAction(id: string): Promise<FaqCategoryActionResult> {
  await requireAdmin();
  await prisma.faqCategory.deleteMany({ where: { id } });
  await revalidate();
  return { ok: true };
}

// 피그마 시안의 기본 대분류 4개를 시안 순서로 만든다. 마이그레이션에 데이터 INSERT를
// 넣지 않는 대신, 대분류가 하나도 없을 때만 어드민이 한 번 눌러 만든다.
export async function createDefaultFaqCategoriesAction(): Promise<FaqCategoryActionResult> {
  await requireAdmin();
  const created = await prisma.$transaction(async (tx) => {
    if ((await tx.faqCategory.count()) > 0) return false;
    await tx.faqCategory.createMany({
      data: DEFAULT_FAQ_CATEGORY_NAMES.map((name, i) => ({ name, sortOrder: i + 1 })),
    });
    return true;
  });
  if (!created) return { ok: false, error: '이미 대분류가 있습니다. 목록을 새로고침해주세요.' };
  await revalidate();
  return { ok: true };
}
