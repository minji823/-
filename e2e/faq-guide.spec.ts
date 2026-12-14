import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { ADMIN } from './support/accounts';
import { prisma } from './support/db';
import { callServerAction } from './support/server-action';

// 메인페이지 「캠페인 허브 이용 안내」(선택형 FAQ) 위젯과 /admin/faqs의 대분류·노출 관리.
//
// The widget toggle is one global row (site_settings id = 1) shared with the
// developer's own dev-DB state, so the suite records its value first and puts
// it back at the end. Categories/FAQs it creates carry a per-run prefix and are
// removed after each test; categories the developer made are left alone.

const RUN = `E2E${Date.now().toString(36).slice(-5)}`;
const name = (label: string) => `${RUN} ${label}`;

const contexts: BrowserContext[] = [];
let originalEnabled: boolean;

function answer(text: string) {
  const props = { textAlignment: 'left', textColor: 'default', backgroundColor: 'default' };
  return [
    {
      id: crypto.randomUUID(),
      type: 'paragraph',
      props,
      content: [{ type: 'text', text, styles: {} }],
      children: [],
    },
  ];
}

async function newPage(browser: Browser, opts: { admin?: boolean; mobile?: boolean } = {}) {
  const ctx = await browser.newContext({
    ...(opts.admin ? { storageState: ADMIN.storageState } : {}),
    ...(opts.mobile ? { viewport: { width: 390, height: 844 } } : {}),
  });
  contexts.push(ctx);
  return ctx.newPage();
}

// Flips the admin switch (which also purges the layout's Data Cache tag) and
// waits for the row to land.
async function setWidgetEnabled(admin: Page, enabled: boolean) {
  await admin.goto('/admin/faqs');
  const toggle = admin.getByRole('switch', { name: '이용 안내 위젯 노출' });
  if ((await toggle.getAttribute('aria-checked')) !== String(enabled)) await toggle.click();
  await expect
    .poll(async () => (await prisma.siteSetting.findUnique({ where: { id: 1 } }))?.faqGuideEnabled)
    .toBe(enabled);
}

async function addCategory(admin: Page, categoryName: string) {
  await admin.getByLabel('새 대분류 이름').fill(categoryName);
  await admin.getByRole('button', { name: '대분류 추가' }).click();
  await expect(admin.getByLabel(`${categoryName} 이름`)).toBeVisible();
  return (await prisma.faqCategory.findFirstOrThrow({ where: { name: categoryName } })).id;
}

const widgetButton = (page: Page) => page.getByRole('button', { name: '캠페인 허브 이용 안내' });

test.beforeAll(async () => {
  originalEnabled =
    (await prisma.siteSetting.findUnique({ where: { id: 1 } }))?.faqGuideEnabled ?? false;
});

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  await prisma.faq.deleteMany({ where: { questionKo: { startsWith: RUN } } });
  await prisma.faqCategory.deleteMany({ where: { name: { startsWith: RUN } } });
});

test.afterAll(async () => {
  // Direct write: the dev server's cached copy expires on its own (60s TTL).
  await prisma.siteSetting.upsert({
    where: { id: 1 },
    create: { id: 1, faqGuideEnabled: originalEnabled },
    update: { faqGuideEnabled: originalEnabled },
  });
  await prisma.$disconnect();
});

test('대분류에 묶은 공개 질문을 메인페이지 위젯에서 대분류 → 질문 → 답변으로 본다', async ({
  browser,
}) => {
  const admin = await newPage(browser, { admin: true });
  await setWidgetEnabled(admin, true);

  const category = name('참여');
  const categoryId = await addCategory(admin, category);
  await prisma.faq.createMany({
    data: [
      {
        questionKo: name('공개 질문'),
        answerKo: answer('E2E 공개 답변 본문'),
        isPublished: true,
        categoryId,
      },
      {
        questionKo: name('비공개 질문'),
        answerKo: answer('보이면 안 되는 답변'),
        isPublished: false,
        categoryId,
      },
      { questionKo: name('분류 없는 질문'), answerKo: answer('기타 답변'), isPublished: true },
    ],
  });
  // A category whose only question is unpublished must not show up at all.
  const hiddenOnly = name('비공개만');
  const hiddenOnlyId = await addCategory(admin, hiddenOnly);
  await prisma.faq.create({
    data: {
      questionKo: name('비공개만 질문'),
      answerKo: answer('x'),
      isPublished: false,
      categoryId: hiddenOnlyId,
    },
  });

  const page = await newPage(browser);
  await page.goto('/');
  // The header renders a desktop and a mobile copy; roles only see the visible one.
  const bubble = page.getByRole('button', { name: /이용 방법이 궁금하세요/ });
  await expect(bubble).toBeVisible();
  await widgetButton(page).click();
  // Opening the widget retires the prompt bubble.
  await expect(bubble).toHaveCount(0);

  const panel = page.getByRole('dialog', { name: '캠페인 허브 이용 안내' });
  await expect(panel.getByRole('button', { name: category })).toBeVisible();
  await expect(panel.getByRole('button', { name: hiddenOnly })).toHaveCount(0);
  await expect(panel.getByRole('link', { name: '1:1 문의 바로가기' })).toHaveAttribute(
    'href',
    '/support/inquiry',
  );

  await panel.getByRole('button', { name: category }).click();
  await expect(panel.getByRole('button', { name: name('공개 질문') })).toBeVisible();
  await expect(panel.getByRole('button', { name: name('비공개 질문') })).toHaveCount(0);

  await panel.getByRole('button', { name: name('공개 질문') }).click();
  await expect(panel.getByRole('heading', { name: name('공개 질문') })).toBeVisible();
  await expect(panel.getByText('E2E 공개 답변 본문')).toBeVisible();

  // Breadcrumb: the category crumb goes back to its question list…
  const crumbs = panel.getByRole('navigation', { name: '현재 위치' });
  await crumbs.getByRole('button', { name: category }).click();
  await expect(panel.getByRole('button', { name: name('공개 질문') })).toBeVisible();
  // …and 「뒤로」 from the list goes up to the categories.
  await panel.getByRole('button', { name: '뒤로' }).click();
  await expect(panel.getByText('어떤 도움이 필요하신가요?')).toBeVisible();

  // Uncategorised questions sit under 「기타」, the last button.
  const buttons = panel.getByRole('list').first().getByRole('button');
  await expect(buttons.last()).toHaveText('기타');
  await buttons.last().click();
  await expect(panel.getByRole('button', { name: name('분류 없는 질문') })).toBeVisible();

  // Closing and reopening starts from the category list again.
  await panel.getByRole('button', { name: '닫기' }).click();
  await expect(panel).toBeHidden();
  await widgetButton(page).click();
  await expect(panel.getByText('어떤 도움이 필요하신가요?')).toBeVisible();

  // Main page only.
  await page.goto('/support/faq');
  await expect(page.getByRole('heading').first()).toBeVisible();
  await expect(widgetButton(page)).toHaveCount(0);
});

test('관리자가 FAQ를 고치면 캐시된 위젯 내용도 바로 바뀐다', async ({ browser }) => {
  const admin = await newPage(browser, { admin: true });
  await setWidgetEnabled(admin, true);
  const category = name('캐시');
  const categoryId = await addCategory(admin, category);
  const faq = await prisma.faq.create({
    data: { questionKo: name('수정 전 질문'), answerKo: answer('x'), categoryId },
  });
  // Rename the category through the UI so the widget cache drops the stale
  // copy cached before this FAQ row existed.
  await admin.getByLabel(`${category} 이름`).fill(`${category}2`);
  await admin
    .getByRole('listitem')
    .filter({ has: admin.getByLabel(`${category} 이름`) })
    .getByRole('button', { name: '저장', exact: true })
    .click();
  await expect(admin.getByLabel(`${category}2 이름`)).toBeVisible();

  const page = await newPage(browser);
  const openCategory = async () => {
    await page.goto('/');
    await widgetButton(page).click();
    const panel = page.getByRole('dialog', { name: '캠페인 허브 이용 안내' });
    await panel.getByRole('button', { name: `${category}2` }).click();
    return panel;
  };
  // Warm the Data Cache with the current text.
  await expect(
    (await openCategory()).getByRole('button', { name: name('수정 전 질문') }),
  ).toBeVisible();

  await admin.goto(`/admin/faqs/${faq.id}/edit`);
  await admin.getByLabel('질문 *').fill(name('수정 후 질문'));
  await admin.getByRole('button', { name: '저장하기' }).click();
  await admin.waitForURL('**/admin/faqs');

  // Well inside the 60s safety TTL, so only the tag purge can explain this.
  const panel = await openCategory();
  await expect(panel.getByRole('button', { name: name('수정 후 질문') })).toBeVisible();
  await expect(panel.getByRole('button', { name: name('수정 전 질문') })).toHaveCount(0);
});

test('모바일 폭에서는 화면 아래 패널로 열린다', async ({ browser }) => {
  const admin = await newPage(browser, { admin: true });
  await setWidgetEnabled(admin, true);

  const page = await newPage(browser, { mobile: true });
  await page.goto('/');
  await widgetButton(page).click();
  const sheet = page.getByRole('dialog', { name: '캠페인 허브 이용 안내' });
  await expect(sheet.getByText('어떤 도움이 필요하신가요?')).toBeVisible();
});

// GA is unconfigured on the E2E server (GA_MEASUREMENT_ID is blanked), so the
// real tag never loads. A recording stub on window.gtag stands in for it:
// trackEvent only needs window.gtag to exist, and GoogleAnalytics never mounts.
type GaCall = { name: string; params?: Record<string, unknown> };

async function recordGa(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __ga: unknown[]; gtag: (...args: unknown[]) => void };
    w.__ga = [];
    w.gtag = (...args: unknown[]) => {
      if (args[0] === 'event') w.__ga.push({ name: args[1], params: args[2] });
    };
  });
  return () => page.evaluate(() => (window as unknown as { __ga: GaCall[] }).__ga.filter(Boolean));
}

const countOf = (calls: GaCall[], eventName: string) =>
  calls.filter((c) => c.name === eventName).length;

test('GA4: 위젯을 열 때마다 faq_guide_open, 질문을 누를 때마다 faq_guide_question_click을 보낸다', async ({
  browser,
}) => {
  const admin = await newPage(browser, { admin: true });
  await setWidgetEnabled(admin, true);
  const category = name('GA');
  const categoryId = await addCategory(admin, category);
  // Longer than GA's 100-character value limit, with a non-BMP character at the cut.
  // 14 + 85 = 99 code points, so the emoji is the 100th: a UTF-16 slice(0, 100)
  // would split its surrogate pair.
  const longQuestion = `${name('긴 질문')} ${'가'.repeat(85)}😀끝`;
  expect(Array.from(longQuestion)[99]).toBe('😀');
  await prisma.faq.createMany({
    data: [
      { questionKo: name('GA 질문'), answerKo: answer('x'), isPublished: true, categoryId },
      { questionKo: longQuestion, answerKo: answer('y'), isPublished: true, categoryId },
    ],
  });

  const page = await newPage(browser);
  const ga = await recordGa(page);
  await page.goto('/');
  const bubble = page.getByRole('button', { name: /이용 방법이 궁금하세요/ });
  await expect(bubble).toBeVisible();
  // Landing and dismissing the bubble send nothing.
  await page.getByRole('button', { name: '안내 닫기' }).click();
  await expect(bubble).toHaveCount(0);
  expect(await ga()).toEqual([]);

  // Icon open → 1. Close (X) → nothing. Reopen → 1 more.
  const panel = page.getByRole('dialog', { name: '캠페인 허브 이용 안내' });
  await widgetButton(page).click();
  await expect(panel).toBeVisible();
  expect(countOf(await ga(), 'faq_guide_open')).toBe(1);
  await panel.getByRole('button', { name: '닫기' }).click();
  await expect(panel).toBeHidden();
  // Radix's dismiss path (Escape, same onOpenChange(false) as an outside click)
  // sends nothing either.
  await widgetButton(page).click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  // Re-clicking the open icon closes it, without an event.
  await widgetButton(page).click();
  await expect(panel).toBeVisible();
  await widgetButton(page).click();
  await expect(panel).toBeHidden();
  expect(countOf(await ga(), 'faq_guide_open')).toBe(3);

  await widgetButton(page).click();
  // Category pick → nothing.
  await panel.getByRole('button', { name: category }).click();
  await expect(panel.getByRole('button', { name: name('GA 질문') })).toBeVisible();
  expect(countOf(await ga(), 'faq_guide_question_click')).toBe(0);

  // Question → 1 with both params.
  await panel.getByRole('button', { name: name('GA 질문') }).click();
  await expect(panel.getByRole('heading', { name: name('GA 질문') })).toBeVisible();
  // 「뒤로」 and the breadcrumb send nothing; opening the same question again counts again.
  await panel.getByRole('button', { name: '뒤로' }).click();
  await panel.getByRole('button', { name: name('GA 질문') }).click();
  await panel
    .getByRole('navigation', { name: '현재 위치' })
    .getByRole('button', { name: category })
    .click();
  await panel.getByRole('button', { name: longQuestion }).click();
  await expect(panel.getByRole('heading', { name: longQuestion })).toBeVisible();

  const clicks = (await ga()).filter((c) => c.name === 'faq_guide_question_click');
  expect(clicks.map((c) => c.params)).toEqual([
    { faq_category: category, faq_question: name('GA 질문') },
    { faq_category: category, faq_question: name('GA 질문') },
    { faq_category: category, faq_question: Array.from(longQuestion).slice(0, 100).join('') },
  ]);
  const cut = clicks[2].params!.faq_question as string;
  expect(Array.from(cut)).toHaveLength(100);
  // No lone surrogate at the cut.
  expect(/[\uD800-\uDBFF]$/.test(cut)).toBe(false);

  // Only these two event names, and opens were never double-counted along the way.
  const all = await ga();
  expect(new Set(all.map((c) => c.name))).toEqual(
    new Set(['faq_guide_open', 'faq_guide_question_click']),
  );
  expect(countOf(all, 'faq_guide_open')).toBe(4);

  // 「1:1 문의 바로가기」 sends nothing either.
  await panel.getByRole('link', { name: '1:1 문의 바로가기' }).click();
  await page.waitForURL(/\/(support\/inquiry|login)/);
  expect(await ga()).toHaveLength(all.length);
});

test('GA4: 말풍선 문구로 열어도, 모바일에서 열어도 faq_guide_open 1건이다', async ({ browser }) => {
  const admin = await newPage(browser, { admin: true });
  await setWidgetEnabled(admin, true);

  for (const mobile of [false, true]) {
    const page = await newPage(browser, { mobile });
    const ga = await recordGa(page);
    await page.goto('/');
    await page.getByRole('button', { name: /이용 방법이 궁금하세요/ }).click();
    await expect(page.getByRole('dialog', { name: '캠페인 허브 이용 안내' })).toBeVisible();
    expect(await ga(), mobile ? 'mobile' : 'desktop').toEqual([{ name: 'faq_guide_open' }]);
  }
});

test('위젯을 끄면 고객에게는 숨고 관리자에게는 보인다', async ({ browser }) => {
  const admin = await newPage(browser, { admin: true });
  await setWidgetEnabled(admin, false);

  const visitor = await newPage(browser);
  await visitor.goto('/');
  await expect(visitor.getByRole('navigation').first()).toBeVisible();
  await expect(widgetButton(visitor)).toHaveCount(0);

  await admin.goto('/');
  await expect(widgetButton(admin)).toBeVisible();

  await setWidgetEnabled(admin, true);
  await visitor.goto('/');
  await expect(widgetButton(visitor)).toBeVisible();
});

test('대분류 이름 검증: 「기타」와 중복 이름은 막는다', async ({ browser }) => {
  const admin = await newPage(browser, { admin: true });
  await admin.goto('/admin/faqs');
  const category = name('중복');
  await addCategory(admin, category);

  await admin.getByLabel('새 대분류 이름').fill('기타');
  await admin.getByRole('button', { name: '대분류 추가' }).click();
  await expect(admin.getByText(/쓸 수 없습니다/)).toBeVisible();

  await admin.getByLabel('새 대분류 이름').fill(category);
  await admin.getByRole('button', { name: '대분류 추가' }).click();
  await expect(admin.getByText('같은 이름의 대분류가 이미 있습니다.')).toBeVisible();
  expect(await prisma.faqCategory.count({ where: { name: category } })).toBe(1);
});

test('같은 이름을 동시에 추가해도 대분류는 하나만 생긴다', async ({ browser, baseURL }) => {
  const admin = await newPage(browser, { admin: true });
  await admin.goto('/admin/faqs');
  const category = name('동시');
  // Both requests can pass the pre-write duplicate check; the unique index on
  // name must turn the loser into a friendly error, not a 500.
  const results = await Promise.all(
    [0, 1].map(() =>
      callServerAction<{ ok: boolean; error?: string }>(admin.request, {
        baseURL: baseURL!,
        path: '/admin/faqs',
        file: 'src/lib/actions/faq-categories.ts',
        name: 'createFaqCategoryAction',
        args: [category],
      }),
    ),
  );
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.find((r) => !r.ok)?.error).toBe('같은 이름의 대분류가 이미 있습니다.');
  expect(await prisma.faqCategory.count({ where: { name: category } })).toBe(1);
});

test('대분류를 지우면 묶여 있던 질문은 남고 기타로 옮겨진다', async ({ browser }) => {
  const admin = await newPage(browser, { admin: true });
  await admin.goto('/admin/faqs');
  const category = name('삭제');
  const categoryId = await addCategory(admin, category);
  const faq = await prisma.faq.create({
    data: { questionKo: name('삭제 대분류 질문'), answerKo: answer('x'), categoryId },
  });
  await admin.reload();

  let confirmText = '';
  admin.once('dialog', (d) => {
    confirmText = d.message();
    void d.accept();
  });
  await admin
    .getByRole('listitem')
    .filter({ has: admin.getByLabel(`${category} 이름`) })
    .getByRole('button', { name: '삭제', exact: true })
    .click();
  await expect(admin.getByLabel(`${category} 이름`)).toHaveCount(0);
  expect(confirmText).toContain('1건');

  const after = await prisma.faq.findUniqueOrThrow({ where: { id: faq.id } });
  expect(after.categoryId).toBeNull();
});

test('대분류 순서를 키보드 끌기로 바꾸면 저장되고, 목록이 바뀐 뒤의 재정렬은 거부된다', async ({
  browser,
  baseURL,
}) => {
  const admin = await newPage(browser, { admin: true });
  await admin.goto('/admin/faqs');
  const first = name('순서1');
  const second = name('순서2');
  const firstId = await addCategory(admin, first);
  const secondId = await addCategory(admin, second);

  // dnd-kit keyboard sensor: Space picks up, arrows move, Space drops.
  const handle = admin.getByRole('button', { name: `${first} 순서 이동` });
  // The sensor measures between steps, so give each key a frame or two.
  await expect(handle).toBeEnabled();
  await handle.focus();
  for (const key of ['Space', 'ArrowDown', 'Space']) {
    await admin.keyboard.press(key);
    await admin.waitForTimeout(250);
  }

  await expect
    .poll(async () => {
      const rows = await prisma.faqCategory.findMany({
        where: { id: { in: [firstId, secondId] } },
        select: { id: true, sortOrder: true },
      });
      const order = (id: string) => rows.find((r) => r.id === id)!.sortOrder;
      return order(firstId) > order(secondId);
    })
    .toBe(true);

  // A stale list (missing a row added elsewhere) must not renumber anything.
  const all = await prisma.faqCategory.findMany({ select: { id: true } });
  const stale = all.map((c) => c.id).filter((id) => id !== secondId);
  const result = await callServerAction<{ ok: boolean; error?: string }>(admin.request, {
    baseURL: baseURL!,
    path: '/admin/faqs',
    file: 'src/lib/actions/faq-categories.ts',
    name: 'reorderFaqCategoriesAction',
    args: [stale],
  });
  expect(result.ok).toBe(false);
});

test('비로그인 방문자는 대분류·노출 관리 액션을 쓸 수 없다', async ({ browser, baseURL }) => {
  // Also compiles the admin page, so the action IDs exist in the manifest.
  const admin = await newPage(browser, { admin: true });
  await setWidgetEnabled(admin, true);

  const visitor = await newPage(browser);
  const call = (file: string, actionName: string, args: unknown[]) =>
    callServerAction<unknown>(visitor.request, {
      baseURL: baseURL!,
      path: '/',
      file,
      name: actionName,
      args,
    }).catch(() => 'rejected');

  await call('src/lib/actions/faq-categories.ts', 'createFaqCategoryAction', [name('침입')]);
  await call('src/lib/actions/site-settings.ts', 'setFaqGuideEnabledAction', [false]);

  expect(await prisma.faqCategory.count({ where: { name: name('침입') } })).toBe(0);
  expect((await prisma.siteSetting.findUnique({ where: { id: 1 } }))?.faqGuideEnabled).toBe(true);
});
