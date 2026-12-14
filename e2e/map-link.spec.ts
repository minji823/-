import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import type { Prisma } from '@prisma/client';

import { ADMIN, INFLUENCER } from './support/accounts';
import { deleteApplicationsOf, prisma, profileIdOf } from './support/db';
import { callServerAction } from './support/server-action';

// 추가 질문 「구글맵 링크」(map_link, 2026-12-09).
//   - 답에 구글맵 주소가 포함돼야 제출된다(서버가 다시 검사한다)
//   - 확정 창: 입력란 아래 안내 상시, 링크가 없으면 칸을 벗어날 때 인라인 문구
//   - 어드민 지원자 상세: 구글맵 주소 부분만 새 탭 링크
//   - 질문 종류를 text → map_link로 바꿔도 기존 답이 보인다(answerFitsField)

const DAY = 24 * 60 * 60 * 1000;
// Seeded always-open 체험단 with no custom fields (prisma/seed.ts). The test
// borrows its confirmation-field slot and restores it afterwards.
const CAMPAIGN = '00000000-0000-0000-0000-000000000103';
const FIELD_ID = 'e2e-pickup';
const LABEL = '픽업 장소';
const LINK = 'https://maps.app.goo.gl/E2eMapLink123';
const HINT = '구글맵에서 장소를 찾은 뒤 [공유] → [링크 복사]한 주소를 붙여 넣어 주세요.';
const INLINE = '구글맵 링크를 입력해 주세요.';
const SERVER_ERROR = `${LABEL} — ${INLINE}`;

type Result = { ok: boolean; error?: string };

let influencerId: string;
let originalFields: Prisma.InputJsonValue;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  influencerId = await profileIdOf(INFLUENCER);
  originalFields = (
    await prisma.campaign.findUniqueOrThrow({
      where: { id: CAMPAIGN },
      select: { extraConfirmationFields: true },
    })
  ).extraConfirmationFields as Prisma.InputJsonValue;
});

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  await deleteApplicationsOf(influencerId);
  await prisma.campaign.update({
    where: { id: CAMPAIGN },
    data: { extraConfirmationFields: originalFields },
  });
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

function setPickupField(kind: 'map_link' | 'text', required = true) {
  return prisma.campaign.update({
    where: { id: CAMPAIGN },
    data: {
      extraConfirmationFields: [{ id: FIELD_ID, kind, label: { ko: LABEL }, required }],
    },
  });
}

function createApplication(
  status: 'selected' | 'confirmed',
  confirmationAnswers: Prisma.InputJsonArray = [],
) {
  return prisma.application.create({
    data: {
      campaignId: CAMPAIGN,
      influencerId,
      status,
      appliedAt: new Date(Date.now() - 2 * DAY),
      // Well past the 3-day confirm deadline.
      visitDate: new Date(Date.now() + 20 * DAY),
      ...(status === 'confirmed' ? { confirmedAt: new Date(), confirmationAnswers } : {}),
    },
    select: { id: true },
  });
}

async function contextAt(browser: Browser, storageState: string, warmPath: string) {
  const context = await browser.newContext({ storageState });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(warmPath);
  await page.close();
  return context;
}

test('구글맵 링크가 없는 답은 서버가 참여 확정을 거절한다', async ({ browser, baseURL }) => {
  await setPickupField('map_link');
  const app = await createApplication('selected');
  const path = `/me/applications/${app.id}`;
  const ctx = await contextAt(browser, INFLUENCER.storageState, path);
  const confirm = (text: string) =>
    callServerAction<Result>(ctx.request, {
      baseURL: baseURL!,
      path,
      file: 'src/lib/actions/applications.ts',
      name: 'confirmParticipationAction',
      args: [
        {
          applicationId: app.id,
          confirmationAnswers: [{ fieldId: FIELD_ID, kind: 'map_link', text }],
        },
      ],
    });

  expect(await confirm('오션 리조트 로비')).toEqual({ ok: false, error: SERVER_ERROR });
  expect(await confirm('https://naver.me/xxxx')).toEqual({ ok: false, error: SERVER_ERROR });
  expect(await confirm('https://www.google.com/maps')).toEqual({ ok: false, error: SERVER_ERROR });
  expect(await confirm(`오션 리조트 로비 ${LINK}`)).toEqual({ ok: true });

  const saved = await prisma.application.findUniqueOrThrow({
    where: { id: app.id },
    select: { status: true, confirmationAnswers: true },
  });
  expect(saved.status).toBe('confirmation_review');
  expect(saved.confirmationAnswers).toEqual([
    { fieldId: FIELD_ID, kind: 'map_link', text: `오션 리조트 로비 ${LINK}` },
  ]);
});

test('확정 창에서 링크가 없으면 칸을 벗어날 때 안내하고, 링크를 넣으면 확정된다', async ({
  browser,
}) => {
  await setPickupField('map_link');
  const app = await createApplication('selected');
  const path = `/me/applications/${app.id}`;
  const page = await (await contextAt(browser, INFLUENCER.storageState, path)).newPage();
  await page.goto(path);

  await page.getByRole('button', { name: '참여 확정', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const input = dialog.getByLabel(LABEL);
  await expect(dialog.getByText(HINT)).toBeVisible();

  // No inline error while typing — only after leaving the field.
  await input.fill('오션 리조트 로비');
  await expect(dialog.getByText(INLINE, { exact: true })).toHaveCount(0);
  await input.blur();
  await expect(dialog.getByText(INLINE, { exact: true })).toBeVisible();

  // Submitting is blocked client-side with the form-level summary.
  await dialog.getByRole('button', { name: '참여 확정하기' }).click();
  await expect(dialog.getByText(SERVER_ERROR)).toBeVisible();
  expect(
    (
      await prisma.application.findUniqueOrThrow({
        where: { id: app.id },
        select: { status: true },
      })
    ).status,
  ).toBe('selected');

  await input.fill(`오션 리조트 로비 ${LINK}`);
  await input.blur();
  await expect(dialog.getByText(INLINE, { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: '참여 확정하기' }).click();
  await expect(page.getByText('참여 확정 신청이 접수되었습니다', { exact: false })).toBeVisible();
  expect(
    (
      await prisma.application.findUniqueOrThrow({
        where: { id: app.id },
        select: { status: true },
      })
    ).status,
  ).toBe('confirmation_review');
});

test('필수가 아닌 구글맵 링크 질문은 비워 둔 채 확정할 수 있다', async ({ browser, baseURL }) => {
  await setPickupField('map_link', false);
  const app = await createApplication('selected');
  const path = `/me/applications/${app.id}`;
  const ctx = await contextAt(browser, INFLUENCER.storageState, path);
  const result = await callServerAction<Result>(ctx.request, {
    baseURL: baseURL!,
    path,
    file: 'src/lib/actions/applications.ts',
    name: 'confirmParticipationAction',
    args: [{ applicationId: app.id, confirmationAnswers: [] }],
  });
  expect(result).toEqual({ ok: true });
});

test('어드민 지원자 상세는 구글맵 주소만 새 탭 링크로 보이고, 텍스트에서 바꾼 질문의 기존 답도 보인다', async ({
  browser,
}) => {
  // Answer stored while the field was still plain text, then the operator
  // switched the field to map_link. The link is wrapped in parentheses so the
  // href must come out without the trailing `)`.
  await setPickupField('map_link');
  await createApplication('confirmed', [
    { fieldId: FIELD_ID, kind: 'text', text: `로비에서 픽업(${LINK})` },
  ]);

  const adminPath = `/admin/applicants/${CAMPAIGN}`;
  const page = await (await contextAt(browser, ADMIN.storageState, adminPath)).newPage();
  await page.goto(adminPath);
  await page
    .getByRole('row')
    .filter({ hasText: INFLUENCER.name })
    .getByRole('button', { name: INFLUENCER.name })
    .click();
  const dialog = page.getByRole('dialog');
  const link = dialog.getByRole('link', { name: LINK });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', LINK);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(dialog.getByText('로비에서 픽업', { exact: false })).toBeVisible();
});
