import { createHmac } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext } from '@playwright/test';

import { INFLUENCER } from './support/accounts';
import { prisma, profileIdOf } from './support/db';
import { callServerAction } from './support/server-action';

// Phone OTP hardening from the 2026-11 security review. The real alimtalk send
// is blanked in E2E, so scenarios seed the OTP row directly and call the
// actions over HTTP (support/server-action.ts).

const PV = 'src/lib/actions/phone-verification.ts';
const RECOVERY = 'src/lib/actions/account-recovery.ts';

// Test-only numbers. PHONE is put on the E2E influencer for the run.
const PHONE = '01099990001';
const OTHER_PHONE = '01099990003';
const IP_FLOOD_PREFIX = '0109999';

let influencerId: string;
let originalPhone: string | null;
const contexts: BrowserContext[] = [];

async function freshContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext();
  contexts.push(context);
  // Compile the pages whose client code imports these actions so their IDs
  // land in the manifest.
  const page = await context.newPage();
  await page.goto('/find-id');
  await page.goto('/reset-password');
  await page.goto('/signup');
  await page.close();
  return context;
}

async function seedOtp(code: string) {
  await prisma.phoneVerification.deleteMany({ where: { phone: PHONE } });
  return prisma.phoneVerification.create({
    data: { phone: PHONE, code, expiresAt: new Date(Date.now() + 5 * 60 * 1000) },
  });
}

test.beforeAll(async () => {
  influencerId = await profileIdOf(INFLUENCER);
  const profile = await prisma.profile.findUniqueOrThrow({
    where: { id: influencerId },
    select: { phone: true },
  });
  originalPhone = profile.phone;
  await prisma.profile.update({ where: { id: influencerId }, data: { phone: PHONE } });
});

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

test.afterAll(async () => {
  await prisma.phoneVerification.deleteMany({ where: { phone: { startsWith: IP_FLOOD_PREFIX } } });
  await prisma.profile.update({ where: { id: influencerId }, data: { phone: originalPhone } });
  await prisma.$disconnect();
});

test('인증한 브라우저만 그 인증으로 아이디 찾기·비밀번호 재설정을 할 수 있다', async ({
  browser,
  baseURL,
}) => {
  await seedOtp('123456');
  const victim = await freshContext(browser);
  const attacker = await freshContext(browser);
  const call = <T>(
    ctx: BrowserContext,
    path: string,
    file: string,
    name: string,
    args: unknown[],
  ) => callServerAction<T>(ctx.request, { baseURL: baseURL!, path, file, name, args });

  expect(await call(victim, '/find-id', PV, 'verifyPhoneOTPAction', [PHONE, '123456'])).toEqual({
    ok: true,
  });

  // Same phone, inside the 5-minute window, but a browser that didn't verify.
  // Before the fix both of these succeeded — the reset one is the takeover.
  const attackerFind = await call<{ ok: boolean }>(
    attacker,
    '/find-id',
    RECOVERY,
    'findEmailByPhoneAction',
    [PHONE],
  );
  expect(attackerFind.ok).toBe(false);
  const attackerReset = await call<{ ok: boolean }>(
    attacker,
    '/reset-password',
    RECOVERY,
    'resetPasswordByPhoneAction',
    [{ phone: PHONE, email: INFLUENCER.email, newPassword: 'Attacker-Pass-123' }],
  );
  expect(attackerReset.ok).toBe(false);

  // The verifying browser holds the proof as an httpOnly cookie and can proceed.
  const cookie = (await victim.cookies()).find((c) => c.name === 'pv_token');
  expect(cookie?.httpOnly).toBe(true);
  const victimFind = await call<{ ok: boolean }>(
    victim,
    '/find-id',
    RECOVERY,
    'findEmailByPhoneAction',
    [PHONE],
  );
  expect(victimFind.ok).toBe(true);
});

test('틀린 코드를 동시에 여러 번 보내도 시도는 5회까지만 소진된다', async ({
  browser,
  baseURL,
}) => {
  const row = await seedOtp('654321');
  const ctx = await freshContext(browser);
  const verify = (code: string) =>
    callServerAction<{ ok: boolean }>(ctx.request, {
      baseURL: baseURL!,
      path: '/find-id',
      file: PV,
      name: 'verifyPhoneOTPAction',
      args: [PHONE, code],
    });

  await Promise.all(Array.from({ length: 10 }, () => verify('000000')));
  const after = await prisma.phoneVerification.findUniqueOrThrow({ where: { id: row.id } });
  expect(after.attempts).toBe(5);
  // The right code no longer helps once the attempts are spent.
  expect((await verify('654321')).ok).toBe(false);
});

test('같은 IP에서 1시간에 20건을 넘으면 인증번호를 보내지 않는다', async ({ browser, baseURL }) => {
  const key = process.env.SUPABASE_SECRET_KEY!;
  const floodIp = '203.0.113.77';
  const ipHash = createHmac('sha256', key).update(`otp-ip:${floodIp}`).digest('hex');
  await prisma.phoneVerification.createMany({
    data: Array.from({ length: 20 }, (_, i) => ({
      phone: `${IP_FLOOD_PREFIX}${String(1000 + i)}`,
      code: '000000',
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      requesterIpHash: ipHash,
    })),
  });

  const ctx = await freshContext(browser);
  const request = (ip: string) =>
    callServerAction<{ ok: boolean; error?: string }>(ctx.request, {
      baseURL: baseURL!,
      path: '/signup',
      file: PV,
      name: 'requestPhoneVerificationAction',
      args: [OTHER_PHONE],
      headers: { 'x-real-ip': ip },
    });

  const limited = await request(floodIp);
  expect(limited.ok).toBe(false);
  expect(limited.error).toContain('요청이 너무 많습니다');

  // Another IP passes the limit and reaches the send step, which fails in E2E
  // (alimtalk keys blanked) — and the claimed row is rolled back with it.
  const other = await request('203.0.113.78');
  expect(other.error ?? '').not.toContain('요청이 너무 많습니다');
  expect(await prisma.phoneVerification.count({ where: { phone: OTHER_PHONE } })).toBe(0);
});
