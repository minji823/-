import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { Prisma } from '@prisma/client';

import { ADMIN, INFLUENCER } from './support/accounts';
import { deleteApplicationsOf, prisma, profileIdOf } from './support/db';
import { createReturnSubmission, readReturnContent } from './support/return-fixtures';
import { callServerAction } from './support/server-action';

// 원고료 지급 체험단·PRO (PR #8, docs/domain.md 원고료 지급 체험단·PRO).
//
// The seed has no 체험단 with a fee, so the suite clones an always-open seeded
// 체험단 into its own campaign and toggles paidArticleFee per scenario. The
// clone is deleted at the end; seeded campaigns are never edited.

const DAY = 24 * 60 * 60 * 1000;
const FEE = 350_000;
const RETURN_ACTIONS = 'src/lib/actions/return-content.ts';
// Unique enough to find the clone through the (uncached) search page.
const TITLE = `[E2E] 원고료지급체험단 ${Date.now()}`;

let influencerId: string;
let campaignId: string;

test.beforeAll(async () => {
  influencerId = await profileIdOf(INFLUENCER);
  const source = await prisma.campaign.findFirstOrThrow({
    where: { campaignType: 'sponsorship', isAlwaysOpen: true, deletedAt: null },
    orderBy: { createdAt: 'asc' },
  });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped on purpose
  const { id, createdAt, updatedAt, ...fields } = source;
  // Nullable Json columns come back as null but must go in as DbNull.
  const data = Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [
      k,
      v === null && /Body(Ko|En|Vi)$/.test(k) ? Prisma.DbNull : v,
    ]),
  ) as unknown as Prisma.CampaignUncheckedCreateInput;
  const clone = await prisma.campaign.create({
    data: { ...data, titleKo: TITLE, paidArticleFee: null },
    select: { id: true },
  });
  campaignId = clone.id;
});

const openContexts: BrowserContext[] = [];

test.afterEach(async () => {
  await Promise.all(openContexts.splice(0).map((c) => c.close()));
  await deleteApplicationsOf(influencerId);
});

test.afterAll(async () => {
  await prisma.campaign.delete({ where: { id: campaignId } });
  await prisma.$disconnect();
});

async function pageAs(browser: Browser, storageState: string): Promise<Page> {
  const context = await browser.newContext({ storageState });
  openContexts.push(context);
  return context.newPage();
}

async function setFee(fee: number | null) {
  await prisma.campaign.update({ where: { id: campaignId }, data: { paidArticleFee: fee } });
}

function fakeDocuments() {
  return (['privacy_consent', 'id_card', 'bank_book'] as const).map((docType) => ({
    path: `${influencerId}/e2e-${crypto.randomUUID()}-${docType}.pdf`,
    name: `${docType}.pdf`,
    size: 1024,
    mimeType: 'application/pdf',
    docType,
  }));
}

// 리턴 대기 건 — 제출 화면이 열리는 상태.
async function createAwaitingReturn(onCampaignId = campaignId) {
  return prisma.application.create({
    data: {
      campaignId: onCampaignId,
      influencerId,
      visitDate: new Date(Date.now() - 3 * DAY),
      status: 'awaiting_return',
      contentDueAt: new Date(Date.now() + 7 * DAY),
    },
    select: { id: true },
  });
}

// 검수 중 건 — 서류는 원고료 지급 캠페인일 때만 붙인다.
async function createUnderReview(withDocuments: boolean) {
  return prisma.application.create({
    data: {
      campaignId,
      influencerId,
      visitDate: new Date(Date.now() - 7 * DAY),
      status: 'under_review',
      contentDueAt: new Date(Date.now() + 7 * DAY),
      returnContent: {
        create: {
          links: [
            { url: 'https://example.com/e2e/fee', bannerInserted: true, captures: [] },
          ] as unknown as Prisma.InputJsonValue,
          documents: (withDocuments ? fakeDocuments() : []) as unknown as Prisma.InputJsonValue,
          media: [],
          status: 'submitted',
          submittedAt: new Date(Date.now() - DAY),
        },
      },
    },
    select: { id: true },
  });
}

test('어드민 폼: 체험단은 미지급이 기본이고, 지급을 고르면 금액이 필수이며 저장된다', async ({
  browser,
}) => {
  await setFee(null);
  const admin = await pageAs(browser, ADMIN.storageState);
  await admin.goto(`/admin/campaigns/${campaignId}/edit`);

  await expect(admin.getByRole('radio', { name: '미지급' })).toBeChecked();
  await expect(admin.getByLabel('원고료 금액 *')).toHaveCount(0);

  await admin.getByRole('radio', { name: '지급', exact: true }).click();
  const fee = admin.getByLabel('원고료 금액 *');
  await expect(fee).toBeVisible();
  await admin.getByRole('button', { name: '저장하기' }).click();
  await expect(admin.getByText('원고료 금액을 1원 이상의 정수로 입력해주세요.')).toBeVisible();

  // 입력 중 세 자리마다 쉼표가 찍히고, 숫자가 아닌 글자는 버려진다.
  await fee.pressSequentially('35만0000');
  await expect(fee).toHaveValue('350,000');
  await admin.getByRole('button', { name: '저장하기' }).click();
  await expect
    .poll(
      async () =>
        (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).paidArticleFee,
    )
    .toBe(FEE);

  // 다시 열면 「지급」과 금액이 그대로, 미지급으로 바꿔 저장하면 금액이 비워진다.
  await admin.goto(`/admin/campaigns/${campaignId}/edit`);
  await expect(admin.getByRole('radio', { name: '지급', exact: true })).toBeChecked();
  await expect(admin.getByLabel('원고료 금액 *')).toHaveValue('350,000');
  await admin.getByRole('radio', { name: '미지급' }).click();
  await admin.getByRole('button', { name: '저장하기' }).click();
  await expect
    .poll(
      async () =>
        (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).paidArticleFee,
    )
    .toBeNull();
});

test('어드민 폼: 기자단 원고료 금액은 유형 선택 아래 한 칸에만 있고 쉼표로 표시된다', async ({
  browser,
}) => {
  // Read-only: opens a seeded 기자단 edit form without saving.
  const paid = await prisma.campaign.findFirstOrThrow({
    where: { campaignType: 'paid_article', deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, paidArticleFee: true },
  });
  const admin = await pageAs(browser, ADMIN.storageState);
  await admin.goto(`/admin/campaigns/${paid.id}/edit`);

  // 언어 탭마다 반복되던 칸이 없어져 한 칸만 남는다.
  const fee = admin.getByLabel('원고료 금액 *');
  await expect(fee).toHaveCount(1);
  await expect(fee).toHaveValue(paid.paidArticleFee!.toLocaleString('en-US'));
  await expect(admin.getByRole('radio', { name: '미지급' })).toHaveCount(0);
});

test('공개 화면: 카드에 「원고료」 라벨과 금액 줄, 상세 제공 내역 위에 원고료 금액이 붙는다', async ({
  page,
}) => {
  await setFee(FEE);
  await page.goto(`/search?q=${encodeURIComponent(TITLE)}`);
  // The search query only matches the clone, so the one card on the page is it.
  await expect(page.getByRole('heading', { name: TITLE, level: 4 })).toBeVisible();
  const badge = page.getByText('원고료', { exact: true });
  await expect(badge).toBeVisible();
  await expect(page.getByText('원고료 350,000원', { exact: true })).toBeVisible();
  // 뱃지 줄은 한 줄(24px)을 넘지 않는다.
  const row = await badge.locator('..').boundingBox();
  expect(row!.height).toBeLessThanOrEqual(24);

  // 원고료가 없으면 카드에 라벨도 금액 줄도 없다.
  await setFee(null);
  await page.reload();
  await expect(page.getByRole('heading', { name: TITLE, level: 4 })).toBeVisible();
  await expect(page.getByText('원고료', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/^원고료 [\d,]+원$/)).toHaveCount(0);
  await setFee(FEE);

  // 마감 뱃지는 정보 뱃지 줄이 아니라 썸네일 위에 있다.
  await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'closed' } });
  try {
    await page.reload();
    const thumbnail = page.locator('a').filter({ has: page.getByRole('img', { name: TITLE }) });
    await expect(thumbnail.getByText('마감', { exact: true })).toBeVisible();
    await expect(page.getByText('마감', { exact: true })).toHaveCount(1);
  } finally {
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'active' } });
  }

  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.getByText('원고료', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('원고료 350,000원')).toBeVisible();
});

test('리턴 제출 화면: 원고료 배너·동의서·서류 3종·체험 사진 칸이 보이고, 서류 없이는 제출되지 않는다', async ({
  browser,
  baseURL,
}) => {
  await setFee(FEE);
  const app = await createAwaitingReturn();
  const page = await pageAs(browser, INFLUENCER.storageState);
  await page.goto(`/me/applications/${app.id}`);

  await expect(page.getByLabel('협찬 표기 배너 이미지 URL')).toHaveValue(
    /\/disclosure\/ko-fee\.png$/,
  );
  await expect(page.getByRole('link', { name: /개인정보활용동의서 다운로드/ })).toBeVisible();
  await expect(page.getByText('신분증 사본').first()).toBeVisible();
  await expect(page.getByText('통장 사본').first()).toBeVisible();
  await expect(page.getByText('체험 사진').first()).toBeVisible();

  // 화면: URL만 넣고 제출하면 빈 서류 칸이 표시된다.
  await page.getByLabel('후기 URL *').fill('https://example.com/e2e/fee-no-docs');
  await page.getByRole('button', { name: '후기 제출' }).click();
  await expect(page.getByText('신분증 사본을 첨부해주세요.').first()).toBeVisible();

  // 서버: 화면을 건너뛰고 서류 없이 보내도 거절된다.
  const result = await callServerAction<{ ok: boolean; error?: string }>(page.request, {
    baseURL: baseURL!,
    path: `/me/applications/${app.id}`,
    file: RETURN_ACTIONS,
    name: 'submitReturnContentAction',
    args: [
      {
        applicationId: app.id,
        links: [{ url: 'https://example.com/e2e/fee-no-docs', bannerInserted: true, captures: [] }],
        documents: [],
        media: [],
      },
    ],
  });
  expect(result.ok).toBe(false);
  expect(await prisma.returnContent.count({ where: { applicationId: app.id } })).toBe(0);

  // 서류 3종을 붙이면 같은 경로로 제출된다.
  const ok = await callServerAction<{ ok: boolean; error?: string }>(page.request, {
    baseURL: baseURL!,
    path: `/me/applications/${app.id}`,
    file: RETURN_ACTIONS,
    name: 'submitReturnContentAction',
    args: [
      {
        applicationId: app.id,
        links: [{ url: 'https://example.com/e2e/fee-docs', bannerInserted: true, captures: [] }],
        documents: fakeDocuments(),
        media: [],
      },
    ],
  });
  expect(ok).toEqual({ ok: true });
  expect((await readReturnContent(app.id)).applicationStatus).toBe('under_review');
});

test('검수 승인하면 「제출 완료」가 되고, 「지급 완료 처리」로 지급 완료가 된다', async ({
  browser,
}) => {
  await setFee(FEE);
  const app = await createUnderReview(true);

  const admin = await pageAs(browser, ADMIN.storageState);
  await admin.goto(`/admin/applicants/${campaignId}`);
  const row = admin.getByRole('row').filter({ hasText: INFLUENCER.name });
  await row.getByRole('button', { name: /리턴 확인하기/ }).click();
  await admin.getByRole('dialog').getByRole('button', { name: '승인 (완료 처리)' }).click();
  await expect(admin.getByText('후기를 승인했습니다.')).toBeVisible();
  expect((await readReturnContent(app.id)).applicationStatus).toBe('completed');

  await admin.reload();
  await expect(row.getByText('제출 완료')).toBeVisible();
  await row.getByRole('button', { name: '지급 완료 처리' }).click();
  await expect.poll(async () => (await readReturnContent(app.id)).applicationStatus).toBe('paid');

  const influencer = await pageAs(browser, INFLUENCER.storageState);
  await influencer.goto(`/me/applications/${app.id}`);
  await expect(
    influencer.getByText('원고료 지급이 완료되었습니다.', { exact: false }),
  ).toBeVisible();
});

test('원고료 없는 체험단은 그대로: 기본 배너, 서류 칸 없음', async ({ browser }) => {
  await setFee(null);
  const app = await createAwaitingReturn();
  const page = await pageAs(browser, INFLUENCER.storageState);
  await page.goto(`/me/applications/${app.id}`);

  await expect(page.getByLabel('협찬 표기 배너 이미지 URL')).toHaveValue(/\/disclosure\/ko\.png$/);
  await expect(page.getByText('신분증 사본')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /개인정보활용동의서 다운로드/ })).toHaveCount(0);
  await expect(page.getByText('체험 사진').first()).toBeVisible();
});

test('원고료 없는 체험단은 승인 시 「완료」로 끝나고 지급 버튼이 없다', async ({ browser }) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/unpaid-approve'],
  });
  const admin = await pageAs(browser, ADMIN.storageState);
  await admin.goto(`/admin/applicants/${app.campaignId}`);
  const row = admin.getByRole('row').filter({ hasText: INFLUENCER.name });
  await row.getByRole('button', { name: /리턴 확인하기/ }).click();
  await admin.getByRole('dialog').getByRole('button', { name: '승인 (완료 처리)' }).click();
  await expect(admin.getByText('후기를 승인했습니다.')).toBeVisible();
  expect((await readReturnContent(app.id)).applicationStatus).toBe('completed');

  await admin.reload();
  await expect(row.getByText('완료', { exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: '지급 완료 처리' })).toHaveCount(0);
});

test('기자단 리턴 화면도 원고료 배너를 쓴다', async ({ browser }) => {
  const paid = await prisma.campaign.findFirstOrThrow({
    where: { campaignType: 'paid_article', deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  const app = await createAwaitingReturn(paid.id);
  const page = await pageAs(browser, INFLUENCER.storageState);
  await page.goto(`/me/applications/${app.id}`);
  await expect(page.getByLabel('협찬 표기 배너 이미지 URL')).toHaveValue(
    /\/disclosure\/ko-fee\.png$/,
  );
});

test('서류 없이 낸 제출은 검수 중에 원고료 옵션을 켜도 서류 없이 수정된다', async ({ browser }) => {
  await setFee(null);
  const app = await createUnderReview(false);
  await setFee(FEE);

  const page = await pageAs(browser, INFLUENCER.storageState);
  await page.goto(`/me/applications/${app.id}`);
  await page.getByRole('button', { name: '제출 내용 수정' }).click();
  await expect(page.getByRole('button', { name: '수정 내용 저장' })).toBeVisible();
  await expect(page.getByText('신분증 사본')).toHaveCount(0);

  await page.getByLabel('후기 URL *').fill('https://example.com/e2e/fee-edited');
  await page.getByRole('button', { name: '수정 내용 저장' }).click();
  const confirm = page.getByRole('alertdialog', { name: '이대로 저장하시겠습니까?' });
  const toast = page.getByText('제출 내용을 수정했습니다.');
  await expect(confirm.or(toast).first()).toBeVisible();
  if (await confirm.isVisible()) await confirm.getByRole('button', { name: '저장하기' }).click();
  await expect(toast).toBeVisible();

  const after = await readReturnContent(app.id);
  expect(after.returnContent.documents).toEqual([]);
});
