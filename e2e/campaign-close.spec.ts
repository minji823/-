import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { ADMIN } from './support/accounts';
import { prisma } from './support/db';

// Admin campaign list → kebab 「마감」 (PR #12). Closes a seeded active campaign
// through the real UI and puts its status back afterwards.

let campaign: { id: string; titleKo: string; isVisible: boolean };
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  const active = await prisma.campaign.findMany({
    where: { status: 'active', deletedAt: null },
    select: { id: true, titleKo: true, isVisible: true },
    orderBy: { createdAt: 'asc' },
  });
  // A title that matches only one campaign, so the list search lands on one row.
  const counts = new Map<string, number>();
  for (const c of active) counts.set(c.titleKo, (counts.get(c.titleKo) ?? 0) + 1);
  const unique = active.find((c) => counts.get(c.titleKo) === 1);
  if (!unique) throw new Error('E2E: 제목이 고유한 모집 중 시드 캠페인이 없습니다.');
  campaign = unique;
});

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  await prisma.campaign.update({
    where: { id: campaign.id },
    data: { status: 'active', isVisible: campaign.isVisible },
  });
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function openList(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({ storageState: ADMIN.storageState });
  contexts.push(ctx);
  const page = await ctx.newPage();
  await page.goto(`/admin/campaigns?q=${encodeURIComponent(campaign.titleKo)}`);
  return page;
}

const rowOf = (page: Page) => page.getByRole('row').filter({ hasText: campaign.titleKo });
const openKebab = async (page: Page) => {
  await rowOf(page).locator('button[aria-haspopup="menu"]').click();
  return page.getByRole('menu');
};

test('모집 중 캠페인은 케밥 메뉴에서 확인 창을 거쳐 마감된다', async ({ browser }) => {
  const page = await openList(browser);

  const menu = await openKebab(page);
  await expect(menu.getByRole('menuitem')).toHaveText(['수정', '복제', '마감']);
  await menu.getByRole('menuitem', { name: '마감' }).click();

  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByText('이 캠페인을 마감하시겠습니까?')).toBeVisible();
  await expect(dialog).toContainText(`「${campaign.titleKo}」의 모집이 즉시 중단됩니다.`);
  await dialog.getByRole('button', { name: '마감하기' }).click();

  await expect(page.getByText('캠페인을 마감했습니다.')).toBeVisible();
  await expect(dialog).toBeHidden();

  await expect
    .poll(async () =>
      prisma.campaign.findUnique({
        where: { id: campaign.id },
        select: { status: true, isVisible: true },
      }),
    )
    .toEqual({ status: 'closed', isVisible: campaign.isVisible });

  // After the dialog closes the page must stay clickable (Radix pointer lock),
  // and a closed campaign no longer offers 「마감」.
  const menuAfter = await openKebab(page);
  await expect(menuAfter.getByRole('menuitem')).toHaveText(['수정', '복제']);
});

test('확인 창에서 취소하면 상태가 바뀌지 않는다', async ({ browser }) => {
  const page = await openList(browser);

  const menu = await openKebab(page);
  await menu.getByRole('menuitem', { name: '마감' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText(`「${campaign.titleKo}」`);

  // Record every text the dialog shows while it animates out — clearing the
  // target on close used to flash 「」 with an empty title.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __dialogTexts: string[] }).__dialogTexts = seen;
    new MutationObserver(() => {
      const el = document.querySelector('[role="alertdialog"]');
      if (el?.textContent) seen.push(el.textContent);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await dialog.getByRole('button', { name: '취소' }).click();
  await expect(dialog).toBeHidden();
  const texts = await page.evaluate(
    () => (window as unknown as { __dialogTexts: string[] }).__dialogTexts,
  );
  expect(texts.filter((t) => t.includes('「」'))).toEqual([]);

  const after = await prisma.campaign.findUnique({
    where: { id: campaign.id },
    select: { status: true },
  });
  expect(after?.status).toBe('active');

  // Menu still opens after cancelling.
  const menuAfter = await openKebab(page);
  await expect(menuAfter.getByRole('menuitem', { name: '마감' })).toBeVisible();
});
