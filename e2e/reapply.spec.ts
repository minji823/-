import { expect, test, type Browser, type BrowserContext } from '@playwright/test';

import { ADMIN, INFLUENCER } from './support/accounts';
import { deleteApplicationsOf, prisma, profileIdOf } from './support/db';
import { callServerAction } from './support/server-action';

// 리턴 승인까지 끝난 참여 뒤의 같은 캠페인 재지원(2026-12-09).
//   - 승인 완료(completed)면 새 지원건으로 받고, 지난 참여 행은 그대로 둔다
//   - 미선정 등 그 밖의 종료는 지금처럼 막는다
//   - 동시에 두 번 내도 새 지원건은 하나뿐이다(부분 유니크 인덱스)
//   - 관리자 지원자 목록에 「재참여」 표시와 이전 참여 내역이 붙는다

const DAY = 24 * 60 * 60 * 1000;
// Seeded always-open 체험단 with no custom fields (prisma/seed.ts) — the apply
// action runs end to end without picking a date window or answering questions.
const ALWAYS_OPEN_CAMPAIGN = '00000000-0000-0000-0000-000000000103';
const PRIOR_RETURN_URL = 'https://blog.naver.com/e2e-reapply/prior';
const ALREADY_APPLIED = '이미 이 캠페인에 지원하셨습니다.';

type Result = { ok: boolean; error?: string };

let influencerId: string;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  influencerId = await profileIdOf(INFLUENCER);
});

test.beforeEach(async () => {
  // A registered blog keeps the action off the network (no live channel lookup);
  // applying needs a verified profile number. Alimtalk is blanked in E2E.
  await prisma.influencer.update({
    where: { id: influencerId },
    data: { blogUrl: 'https://blog.naver.com/e2e-reapply' },
  });
  await prisma.profile.update({
    where: { id: influencerId },
    data: { phone: `0103${String(Date.now()).slice(-7)}` },
  });
});

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  await deleteApplicationsOf(influencerId);
  await prisma.influencer.update({ where: { id: influencerId }, data: { blogUrl: null } });
  await prisma.profile.update({ where: { id: influencerId }, data: { phone: null } });
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function contextAt(browser: Browser, storageState: string, warmPath: string) {
  const context = await browser.newContext({ storageState });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(warmPath);
  await page.close();
  return context;
}

function kstDate(offsetDays: number): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000 + offsetDays * DAY).toISOString().slice(0, 10);
}

// A finished participation in the always-open campaign: the given end state, and
// for completed an approved return post.
function createPrior(status: 'completed' | 'rejected') {
  return prisma.application.create({
    data: {
      campaignId: ALWAYS_OPEN_CAMPAIGN,
      influencerId,
      status,
      appliedAt: new Date(Date.now() - 40 * DAY),
      visitDate: new Date(Date.now() - 30 * DAY),
      ...(status === 'completed'
        ? {
            confirmedAt: new Date(Date.now() - 35 * DAY),
            returnContent: {
              create: {
                links: [{ url: PRIOR_RETURN_URL, bannerInserted: true, captures: [] }],
                status: 'approved',
              },
            },
          }
        : {}),
    },
    select: { id: true },
  });
}

async function applyAs(browser: Browser, baseURL: string) {
  const path = `/campaigns/${ALWAYS_OPEN_CAMPAIGN}`;
  const ctx = await contextAt(browser, INFLUENCER.storageState, path);
  return () =>
    callServerAction<Result>(ctx.request, {
      baseURL,
      path,
      file: 'src/lib/actions/applications.ts',
      name: 'applyToCampaignAction',
      args: [
        {
          campaignId: ALWAYS_OPEN_CAMPAIGN,
          visitDate: kstDate(30),
          numAdults: 1,
          numChildren: 0,
        },
      ],
    });
}

test('리턴 승인까지 마친 캠페인에 다시 지원하면 새 지원건이 생기고 지난 참여는 그대로 남는다', async ({
  browser,
  baseURL,
}) => {
  const prior = await createPrior('completed');

  // The detail page offers the apply button instead of 「지원 완료」.
  const influencerCtx = await contextAt(
    browser,
    INFLUENCER.storageState,
    `/campaigns/${ALWAYS_OPEN_CAMPAIGN}`,
  );
  const detail = await influencerCtx.newPage();
  await detail.goto(`/campaigns/${ALWAYS_OPEN_CAMPAIGN}`);
  await expect(detail.getByRole('button', { name: '지원하기' }).first()).toBeVisible();
  await expect(detail.getByRole('button', { name: '지원 완료' })).toHaveCount(0);

  const apply = await applyAs(browser, baseURL!);
  expect(await apply()).toEqual({ ok: true });

  const rows = await prisma.application.findMany({
    where: { campaignId: ALWAYS_OPEN_CAMPAIGN, influencerId },
    orderBy: { appliedAt: 'asc' },
    select: { id: true, status: true, returnContent: { select: { status: true } } },
  });
  expect(rows).toHaveLength(2);
  expect(rows[0]).toEqual({
    id: prior.id,
    status: 'completed',
    returnContent: { status: 'approved' },
  });
  expect(rows[1].status).toBe('pending');
  expect(rows[1].returnContent).toBeNull();

  // The new application is in flight again, so a further apply is blocked.
  expect(await apply()).toEqual({ ok: false, error: ALREADY_APPLIED });

  // Admin: only the new row carries 「재참여」, and its detail lists the prior one.
  const adminPath = `/admin/applicants/${ALWAYS_OPEN_CAMPAIGN}`;
  const page = await (await contextAt(browser, ADMIN.storageState, adminPath)).newPage();
  await page.goto(adminPath);
  const mine = page.getByRole('row').filter({ hasText: INFLUENCER.name });
  await expect(mine).toHaveCount(2);
  const rejoinRow = mine.filter({ hasText: '재참여' });
  await expect(rejoinRow).toHaveCount(1);
  await rejoinRow.getByRole('button', { name: INFLUENCER.name }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('이전 참여', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('link', { name: PRIOR_RETURN_URL })).toBeVisible();
});

test('미선정으로 끝난 캠페인에는 다시 지원할 수 없다', async ({ browser, baseURL }) => {
  await createPrior('rejected');
  const apply = await applyAs(browser, baseURL!);
  expect(await apply()).toEqual({ ok: false, error: ALREADY_APPLIED });
  expect(
    await prisma.application.count({ where: { campaignId: ALWAYS_OPEN_CAMPAIGN, influencerId } }),
  ).toBe(1);
});

test('리턴 승인 뒤 재지원을 동시에 두 번 보내도 새 지원건은 하나만 생긴다', async ({
  browser,
  baseURL,
}) => {
  await createPrior('completed');
  const apply = await applyAs(browser, baseURL!);

  const results = await Promise.all([apply(), apply()]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.find((r) => !r.ok)?.error).toBe(ALREADY_APPLIED);
  expect(
    await prisma.application.count({
      where: { campaignId: ALWAYS_OPEN_CAMPAIGN, influencerId, status: 'pending' },
    }),
  ).toBe(1);
});
