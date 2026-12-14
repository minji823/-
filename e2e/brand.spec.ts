import { expect, test, type BrowserContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

import { ADMIN, INFLUENCER } from './support/accounts';
import { deleteApplicationsOf, prisma, profileIdOf, supabaseAdmin } from './support/db';
import { seededCampaignId } from './support/return-fixtures';
import { callServerAction } from './support/server-action';

// Brand-facing hardening from the 2026-11 security review. The E2E suite has no
// standing brand account, so the password-change scenario provisions one through
// the real admin action and removes it afterwards.

const DAY = 24 * 60 * 60 * 1000;
type Result = { ok: boolean; error?: string };

let influencerId: string;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  influencerId = await profileIdOf(INFLUENCER);
});

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  await deleteApplicationsOf(influencerId);
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

test('확정 정보 첨부 경로를 이용 정보 파일로 붙일 수 없다', async ({ browser, baseURL }) => {
  const campaignId = await seededCampaignId('sponsorship');
  // Fake storage paths: the action validates paths, it never reads the objects.
  const confirmationFile = `${influencerId}/e2e-confirm-${crypto.randomUUID()}`;
  const freshUpload = `${influencerId}/e2e-usage-${crypto.randomUUID()}`;
  const app = await prisma.application.create({
    data: {
      campaignId,
      influencerId,
      status: 'confirmed',
      visitDate: new Date(Date.now() + 20 * DAY),
      confirmedAt: new Date(),
      confirmationAnswers: [
        {
          fieldId: 'id-card',
          kind: 'file',
          files: [{ path: confirmationFile, name: 'id.pdf', size: 1, mimeType: 'application/pdf' }],
        },
      ],
    },
    select: { id: true },
  });

  const adminPath = `/admin/applicants/${campaignId}`;
  const ctx = await browser.newContext({ storageState: ADMIN.storageState });
  contexts.push(ctx);
  const page = await ctx.newPage();
  await page.goto(adminPath);
  await page.close();
  const save = (path: string) =>
    callServerAction<Result>(ctx.request, {
      baseURL: baseURL!,
      path: adminPath,
      file: 'src/lib/actions/application-usage-info.ts',
      name: 'updateApplicationUsageInfoAction',
      args: [
        {
          applicationId: app.id,
          files: [{ path, name: 'voucher.pdf', size: 1, mimeType: 'application/pdf' }],
          note: '',
        },
      ],
    });

  // Before the fix this saved — and a brand could then open the ID scan (usage
  // files are brand-readable) or delete it by saving again without it.
  expect((await save(confirmationFile)).ok).toBe(false);
  // A fresh upload (referenced nowhere yet) is still accepted.
  expect((await save(freshUpload)).ok).toBe(true);
  const after = await prisma.application.findUniqueOrThrow({ where: { id: app.id } });
  expect(JSON.stringify(after.confirmationAnswers)).toContain(confirmationFile);
});

test('임시 비밀번호 계정은 user_metadata를 고쳐도 비밀번호를 바꾸기 전까지 막힌다', async ({
  browser,
  baseURL,
}) => {
  const adminCtx = await browser.newContext({ storageState: ADMIN.storageState });
  contexts.push(adminCtx);
  const warm = await adminCtx.newPage();
  await warm.goto('/admin/brands');
  await warm.close();

  const created = await callServerAction<Result & { email?: string; password?: string }>(
    adminCtx.request,
    {
      baseURL: baseURL!,
      path: '/admin/brands',
      file: 'src/lib/actions/brand.ts',
      name: 'createBrandAccountAction',
      args: [
        {
          emailMode: 'synthetic',
          slug: `e2e-brand-${Date.now().toString(36)}`,
          contactName: 'E2E 입점사',
          businessName: 'E2E 상호',
        },
      ],
    },
  );
  expect(created.ok).toBe(true);
  const email = created.email!;
  const brandId = (await prisma.profile.findFirstOrThrow({ where: { email } })).id;

  try {
    const brand = await browser.newContext({ baseURL, locale: 'ko-KR' });
    contexts.push(brand);
    const page = await brand.newPage();
    await page.goto('/login');
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(created.password!);
    await page.locator('#password').press('Enter');
    // The login action's redirect renders its target inside the action response,
    // so the proxy only sees the *next* navigation — check it there.
    await page.waitForURL((url) => !url.pathname.endsWith('/login'));
    await page.goto('/brand');
    await expect(page).toHaveURL(/\/change-password/);

    // The old bypass: clear the flag through the user's own session. It lived in
    // user_metadata, which the user may write.
    const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await anon.auth.signInWithPassword({ email, password: created.password! });
    const cleared = await anon.auth.updateUser({ data: { must_change_password: false } });
    expect(cleared.error).toBeNull();

    await page.goto('/brand');
    await expect(page).toHaveURL(/\/change-password/);

    // Changing the password lifts it.
    const warmChange = await brand.newPage();
    await warmChange.goto('/change-password');
    await warmChange.close();
    const change = (currentPassword: string) =>
      callServerAction<Result>(brand.request, {
        baseURL: baseURL!,
        path: '/change-password',
        file: 'src/lib/actions/password.ts',
        name: 'changePasswordAction',
        args: [{ currentPassword, newPassword: 'E2eBrandNew2026!' }],
      });
    // A session alone is not enough any more — the current (temporary) password
    // has to match.
    const wrong = await change('not-the-temp-password');
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toContain('현재 비밀번호');
    await page.goto('/brand');
    await expect(page).toHaveURL(/\/change-password/);

    const changed = await change(created.password!);
    expect(changed.ok).toBe(true);
    await page.goto('/brand');
    await expect(page).toHaveURL(/\/brand$/);
  } finally {
    await prisma.brand.deleteMany({ where: { id: brandId } });
    await prisma.profile.deleteMany({ where: { id: brandId } });
    await supabaseAdmin().auth.admin.deleteUser(brandId);
  }
});
