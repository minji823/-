import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import { ADMIN, INFLUENCER } from './support/accounts';
import { deleteApplicationsOf, prisma, profileIdOf } from './support/db';
import { createReturnSubmission, linkUrls, readReturnContent } from './support/return-fixtures';

// 리턴 검수 중 제출 내용 수정 (PR #6, docs/features.md §3.11-10).

const DAY = 24 * 60 * 60 * 1000;
let influencerId: string;

test.beforeAll(async () => {
  influencerId = await profileIdOf(INFLUENCER);
});

// Each scenario opens its own admin/influencer contexts. Close them before
// deleting the data — a page still open on a deleted application keeps making
// requests for it and the server logs errors that belong to no test.
const openContexts: BrowserContext[] = [];

test.afterEach(async () => {
  await Promise.all(openContexts.splice(0).map((c) => c.close()));
  await deleteApplicationsOf(influencerId);
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

async function pageAs(browser: Browser, storageState: string): Promise<Page> {
  const context = await browser.newContext({ storageState });
  openContexts.push(context);
  return context.newPage();
}

// The title keyword check reads the external URL, so whether the confirm
// dialog appears depends on the network. Accept it when it does.
async function saveEdit(page: Page) {
  await page.getByRole('button', { name: '수정 내용 저장' }).click();
  const confirm = page.getByRole('alertdialog', { name: '이대로 저장하시겠습니까?' });
  const toast = page.getByText('제출 내용을 수정했습니다.');
  await expect(confirm.or(toast).first()).toBeVisible();
  if (await confirm.isVisible()) await confirm.getByRole('button', { name: '저장하기' }).click();
}

async function openEdit(page: Page, applicationId: string) {
  await page.goto(`/me/applications/${applicationId}`);
  await page.getByRole('button', { name: '제출 내용 수정' }).click();
  await expect(page.getByRole('button', { name: '수정 내용 저장' })).toBeVisible();
}

// Admin: per-campaign applicant list → 「리턴 확인하기」 opens the detail on the return tab.
async function openAdminReturn(page: Page, campaignId: string) {
  await page.goto(`/admin/applicants/${campaignId}`);
  const row = page.getByRole('row').filter({ hasText: INFLUENCER.name });
  await row.getByRole('button', { name: /리턴 확인하기/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: '승인 (완료 처리)' })).toBeVisible();
  return dialog;
}

test('제출자가 링크를 고쳐 저장하면 회차·이력 없이 덮어쓰고 관리자에게 수정 표시가 붙는다', async ({
  browser,
}) => {
  // 기한 안에 냈지만(이틀 전 제출, 어제 마감) 마감 뒤에 고치는 건 — 운영 결정상
  // 「기한 경과 제출」은 마지막 수정 시각 기준이다.
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/before'],
    submittedAt: new Date(Date.now() - 2 * DAY),
    contentDueAt: new Date(Date.now() - DAY),
  });
  const before = await readReturnContent(app.id);

  const influencer = await pageAs(browser, INFLUENCER.storageState);
  await openEdit(influencer, app.id);
  // 수정 모드: 「이전 제출」 뱃지·원고료 안내 없음, 기존 링크가 채워져 있다.
  await expect(influencer.getByText('이전 제출')).toHaveCount(0);
  const url = influencer.getByLabel('후기 URL *');
  await expect(url).toHaveValue('https://example.com/e2e/before');
  await url.fill('https://example.com/e2e/after');
  await saveEdit(influencer);

  await expect(influencer.getByText('제출 내용을 수정했습니다.')).toBeVisible();
  await expect(influencer.getByRole('button', { name: '수정 내용 저장' })).toHaveCount(0);
  await expect(
    influencer.getByRole('link', { name: 'https://example.com/e2e/after' }),
  ).toBeVisible();

  const after = await readReturnContent(app.id);
  expect(linkUrls(after.returnContent.links)).toEqual(['https://example.com/e2e/after']);
  expect(after.returnContent.status).toBe('submitted');
  expect(after.applicationStatus).toBe('under_review');
  expect(after.historyCount).toBe(before.historyCount);
  expect(after.returnContent.editedAt).not.toBeNull();
  expect(after.returnContent.submittedAt.getTime()).toBeGreaterThan(
    before.returnContent.submittedAt.getTime(),
  );

  const admin = await pageAs(browser, ADMIN.storageState);
  const dialog = await openAdminReturn(admin, app.campaignId);
  await expect(dialog.getByText(/^제출자 수정 /)).toBeVisible();
  await expect(dialog.getByText('기한 경과 제출')).toBeVisible();
});

test('[취소]하면 저장하지 않고 원래 제출 내용으로 돌아간다', async ({ browser }) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/keep'],
  });
  const before = await readReturnContent(app.id);

  const page = await pageAs(browser, INFLUENCER.storageState);
  await openEdit(page, app.id);
  await page.getByLabel('후기 URL *').fill('https://example.com/e2e/discarded');
  await page.getByRole('button', { name: '취소', exact: true }).click();

  await expect(page.getByRole('button', { name: '제출 내용 수정' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'https://example.com/e2e/keep' })).toBeVisible();
  const after = await readReturnContent(app.id);
  expect(after.returnContent.submittedAt).toEqual(before.returnContent.submittedAt);
  expect(linkUrls(after.returnContent.links)).toEqual(['https://example.com/e2e/keep']);
  expect(after.returnContent.editedAt).toBeNull();
});

test('기자단 건에서 필수 서류를 모두 빼면 저장되지 않는다', async ({ browser }) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'paid_article',
    paidArticleKind: 'top_exposure',
    urls: ['https://example.com/e2e/paid'],
  });
  const before = await readReturnContent(app.id);

  const page = await pageAs(browser, INFLUENCER.storageState);
  await openEdit(page, app.id);
  // 신분증 사본은 한 장이므로 X 한 번이면 비게 된다.
  await page.getByRole('button', { name: /^신분증 사본 .+ 제거$/ }).click();
  await page.getByRole('button', { name: '수정 내용 저장' }).click();
  const confirm = page.getByRole('alertdialog', { name: '이대로 저장하시겠습니까?' });
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.getByRole('button', { name: '저장하기' }).click();
  }

  await expect(page.getByText('신분증 사본을 첨부해주세요.').first()).toBeVisible();
  await expect(page.getByText('제출 내용을 수정했습니다.')).toHaveCount(0);
  const after = await readReturnContent(app.id);
  expect(after.returnContent.documents).toEqual(before.returnContent.documents);
  expect(after.returnContent.editedAt).toBeNull();
});

test('관리자가 상세를 연 사이 제출자가 고치면 승인이 거절된다', async ({ browser }) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/seen-by-admin'],
  });

  const admin = await pageAs(browser, ADMIN.storageState);
  const dialog = await openAdminReturn(admin, app.campaignId);

  const influencer = await pageAs(browser, INFLUENCER.storageState);
  await openEdit(influencer, app.id);
  await influencer.getByLabel('후기 URL *').fill('https://example.com/e2e/changed-meanwhile');
  await saveEdit(influencer);
  await expect(influencer.getByText('제출 내용을 수정했습니다.')).toBeVisible();

  await dialog.getByRole('button', { name: '승인 (완료 처리)' }).click();
  await expect(
    admin.getByText(/제출자가 제출 내용을 수정했거나 이미 검수된 건입니다/),
  ).toBeVisible();
  await expect(admin.getByRole('dialog')).toHaveCount(0);

  const after = await readReturnContent(app.id);
  expect(after.returnContent.status).toBe('submitted');
  expect(after.applicationStatus).toBe('under_review');

  // 다시 열면 바뀐 내용과 수정 표시가 보인다.
  const reopened = await openAdminReturn(admin, app.campaignId);
  await expect(reopened.getByText('https://example.com/e2e/changed-meanwhile')).toBeVisible();
  await expect(reopened.getByText(/^제출자 수정 /)).toBeVisible();
});

test('관리자가 상세를 연 사이 제출자가 고치면 재제출 요청도 거절된다', async ({ browser }) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/reject-race'],
  });

  const admin = await pageAs(browser, ADMIN.storageState);
  const dialog = await openAdminReturn(admin, app.campaignId);

  const influencer = await pageAs(browser, INFLUENCER.storageState);
  await openEdit(influencer, app.id);
  await influencer.getByLabel('후기 URL *').fill('https://example.com/e2e/reject-race-changed');
  await saveEdit(influencer);
  await expect(influencer.getByText('제출 내용을 수정했습니다.')).toBeVisible();

  await dialog.getByLabel('검수 메모 (재제출 시 필수)').fill('E2E 재제출 사유');
  await dialog.getByRole('button', { name: '재제출 요청' }).click();
  await expect(
    admin.getByText(/제출자가 제출 내용을 수정했거나 이미 검수된 건입니다/),
  ).toBeVisible();

  const after = await readReturnContent(app.id);
  expect(after.returnContent.status).toBe('submitted');
  expect(after.applicationStatus).toBe('under_review');
});

test('다른 곳에서 이미 검수한 건을 다시 승인하면 거절된다', async ({ browser }) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/double-review'],
  });

  const admin = await pageAs(browser, ADMIN.storageState);
  const dialog = await openAdminReturn(admin, app.campaignId);
  // 다른 탭·다른 검수자가 먼저 승인한 상황.
  await prisma.$transaction([
    prisma.returnContent.update({
      where: { applicationId: app.id },
      data: { status: 'approved', reviewedAt: new Date() },
    }),
    prisma.application.update({ where: { id: app.id }, data: { status: 'completed' } }),
  ]);

  await dialog.getByRole('button', { name: '승인 (완료 처리)' }).click();
  // 상태가 이미 바뀌었으면 단계 검사에서, 같은 순간이면 조건부 갱신에서 거절된다.
  await expect(
    admin.getByText(/검수 대기 단계의 신청만 검수할 수 있습니다|이미 검수된 건입니다/),
  ).toBeVisible();
  const after = await readReturnContent(app.id);
  expect(after.returnContent.status).toBe('approved');
  expect(after.returnContent.sheetSyncRequestedAt).toBeNull();
});

test('수정이 없는 건은 정상 승인되고, 승인 뒤에는 수정 버튼이 사라진다', async ({ browser }) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/plain-approve'],
  });

  const admin = await pageAs(browser, ADMIN.storageState);
  const dialog = await openAdminReturn(admin, app.campaignId);
  await dialog.getByRole('button', { name: '승인 (완료 처리)' }).click();
  await expect(admin.getByText('후기를 승인했습니다.')).toBeVisible();

  const after = await readReturnContent(app.id);
  expect(after.returnContent.status).toBe('approved');
  expect(after.applicationStatus).toBe('completed');

  const influencer = await pageAs(browser, INFLUENCER.storageState);
  await influencer.goto(`/me/applications/${app.id}`);
  await expect(
    influencer.getByRole('link', { name: 'https://example.com/e2e/plain-approve' }),
  ).toBeVisible();
  await expect(influencer.getByRole('button', { name: '제출 내용 수정' })).toHaveCount(0);
});

test('재제출 요청 건은 기존 제출 폼이 나오고, 재제출하면 수정 표시가 지워진다', async ({
  browser,
}) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/rejected'],
    reviewStatus: 'rejected',
    editedAt: new Date(Date.now() - DAY),
  });

  const page = await pageAs(browser, INFLUENCER.storageState);
  await page.goto(`/me/applications/${app.id}`);
  await expect(page.getByRole('button', { name: '제출 내용 수정' })).toHaveCount(0);
  await page.getByLabel('후기 URL *').fill('https://example.com/e2e/resubmitted');
  await page.getByRole('button', { name: '후기 제출' }).click();
  const confirm = page.getByRole('alertdialog', { name: '이대로 제출하시겠습니까?' });
  const toast = page.getByText('후기를 제출했습니다.');
  await expect(confirm.or(toast).first()).toBeVisible();
  if (await confirm.isVisible()) await confirm.getByRole('button', { name: '제출하기' }).click();
  await expect(toast).toBeVisible();

  const after = await readReturnContent(app.id);
  expect(after.returnContent.status).toBe('submitted');
  expect(after.returnContent.editedAt).toBeNull();
  expect(after.historyCount).toBe(1);
});

test('지원자 목록에 개발용 되돌리기 버튼이 없다', async ({ browser }) => {
  const app = await createReturnSubmission({
    influencerId,
    campaignType: 'sponsorship',
    urls: ['https://example.com/e2e/no-rollback'],
  });
  const admin = await pageAs(browser, ADMIN.storageState);
  await admin.goto(`/admin/applicants/${app.campaignId}`);
  await expect(admin.getByRole('row').filter({ hasText: INFLUENCER.name })).toBeVisible();
  await expect(admin.getByTitle('개발용: 한 단계 이전 상태로 되돌리기')).toHaveCount(0);
});
