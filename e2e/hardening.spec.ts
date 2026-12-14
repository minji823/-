import { expect, test, type Browser, type BrowserContext } from '@playwright/test';

import { INFLUENCER } from './support/accounts';
import { deleteApplicationsOf, prisma, profileIdOf, supabaseAdmin } from './support/db';
import { callServerAction } from './support/server-action';

// Low-severity follow-ups from the 2026-11 security review: a reapply race and
// submitted inquiry attachments their author could still delete.

const DAY = 24 * 60 * 60 * 1000;
// Seeded always-open 체험단 with no custom fields (prisma/seed.ts) — the apply
// action runs end to end without picking a date window or answering questions.
const ALWAYS_OPEN_CAMPAIGN = '00000000-0000-0000-0000-000000000103';

type Result = { ok: boolean; error?: string };

let influencerId: string;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  influencerId = await profileIdOf(INFLUENCER);
});

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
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

// The suite's influencer has no phone. Applying needs one now (verified profile
// number only), so scenarios that apply give it a throwaway number. Alimtalk is
// blanked in E2E, so nothing is sent to it.
async function setProfilePhone(phone: string | null) {
  await prisma.profile.update({ where: { id: influencerId }, data: { phone } });
}
const TEST_PHONE = `0109${String(Date.now()).slice(-7)}`;

test.describe('재신청', () => {
  test.beforeEach(async () => {
    await setProfilePhone(TEST_PHONE);
  });

  test.afterEach(async () => {
    await deleteApplicationsOf(influencerId);
    await prisma.influencer.update({ where: { id: influencerId }, data: { blogUrl: null } });
    await setProfilePhone(null);
  });

  test('본인이 취소한 신청을 동시에 두 번 재신청해도 한 번만 반영된다', async ({
    browser,
    baseURL,
  }) => {
    // A registered blog keeps the action off the network (no live channel lookup).
    await prisma.influencer.update({
      where: { id: influencerId },
      data: { blogUrl: 'https://blog.naver.com/e2e-reapply' },
    });
    const app = await prisma.application.create({
      data: {
        campaignId: ALWAYS_OPEN_CAMPAIGN,
        influencerId,
        status: 'cancelled',
        visitDate: new Date(Date.now() + 20 * DAY),
        changes: { create: { type: 'application_cancel', status: 'approved' } },
      },
      select: { id: true },
    });

    const path = `/campaigns/${ALWAYS_OPEN_CAMPAIGN}`;
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    const reapply = () =>
      callServerAction<Result>(ctx.request, {
        baseURL: baseURL!,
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

    const results = await Promise.all([reapply(), reapply()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)?.error).toBe('이미 이 캠페인에 지원하셨습니다.');

    const after = await prisma.application.findUniqueOrThrow({
      where: { id: app.id },
      select: { status: true, changes: { where: { type: 'reapply' }, select: { id: true } } },
    });
    expect(after.status).toBe('pending');
    // Before the fix both requests rewrote the row and logged a reapply each.
    expect(after.changes).toHaveLength(1);
  });
});

test.describe('신청 연락처', () => {
  test.beforeEach(async () => {
    await prisma.influencer.update({
      where: { id: influencerId },
      data: { blogUrl: 'https://blog.naver.com/e2e-phone' },
    });
  });

  test.afterEach(async () => {
    await deleteApplicationsOf(influencerId);
    await prisma.influencer.update({ where: { id: influencerId }, data: { blogUrl: null } });
    await setProfilePhone(null);
  });

  test('번호가 없는 계정은 신청할 수 없고, 폼에 적은 번호는 프로필에 저장되지 않는다', async ({
    browser,
    baseURL,
  }) => {
    await setProfilePhone(null);
    const typed = `0108${String(Date.now()).slice(-7)}`;
    const path = `/campaigns/${ALWAYS_OPEN_CAMPAIGN}`;
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    const applied = await callServerAction<Result>(ctx.request, {
      baseURL: baseURL!,
      path,
      file: 'src/lib/actions/applications.ts',
      name: 'applyToCampaignAction',
      // `phone` is no longer part of the input — sent anyway, as an old client would.
      args: [
        {
          campaignId: ALWAYS_OPEN_CAMPAIGN,
          phone: typed,
          visitDate: kstDate(30),
          numAdults: 1,
          numChildren: 0,
        },
      ],
    });

    expect(applied.ok).toBe(false);
    expect(applied.error).toContain('휴대폰 인증');
    // Before the fix this claimed the typed number for the account, unverified.
    const profile = await prisma.profile.findUniqueOrThrow({ where: { id: influencerId } });
    expect(profile.phone).toBeNull();
    expect(await prisma.application.count({ where: { influencerId } })).toBe(0);
  });

  test('검토 대기 신청을 고쳐도 폼에 적은 번호는 프로필에 저장되지 않는다', async ({
    browser,
    baseURL,
  }) => {
    await setProfilePhone(null);
    const app = await prisma.application.create({
      data: {
        campaignId: ALWAYS_OPEN_CAMPAIGN,
        influencerId,
        status: 'pending',
        visitDate: new Date(Date.now() + 20 * DAY),
      },
      select: { id: true },
    });
    const path = `/me/applications/${app.id}`;
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    const edited = await callServerAction<Result>(ctx.request, {
      baseURL: baseURL!,
      path,
      file: 'src/lib/actions/application-changes.ts',
      name: 'updatePendingApplicationAction',
      args: [
        {
          applicationId: app.id,
          visitDate: kstDate(31),
          numAdults: 1,
          numChildren: 0,
          phone: `0107${String(Date.now()).slice(-7)}`,
        },
      ],
    });

    // The edit itself still goes through — only the phone is ignored.
    expect(edited.ok).toBe(true);
    const profile = await prisma.profile.findUniqueOrThrow({ where: { id: influencerId } });
    expect(profile.phone).toBeNull();
  });
});

test.describe('문의 첨부', () => {
  let inquiryId: string | undefined;

  test.afterEach(async () => {
    if (inquiryId) await prisma.inquiry.delete({ where: { id: inquiryId } });
    inquiryId = undefined;
  });

  test('제출한 문의의 첨부는 작성자도 지울 수 없다', async ({ browser, baseURL }) => {
    // Fake storage paths: removing a missing object succeeds, so the result
    // reflects the server's decision, not the storage state.
    const submitted = `${influencerId}/e2e-inquiry-${crypto.randomUUID()}`;
    const draft = `${influencerId}/e2e-inquiry-${crypto.randomUUID()}`;
    inquiryId = (
      await prisma.inquiry.create({
        data: {
          authorId: influencerId,
          category: 'campaign_apply',
          title: 'E2E 첨부 삭제 확인',
          body: 'E2E',
          attachments: [{ path: submitted, name: 'receipt.png', size: 1, mimeType: 'image/png' }],
        },
        select: { id: true },
      })
    ).id;

    const path = '/support/inquiry';
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    const remove = (target: string) =>
      callServerAction<Result>(ctx.request, {
        baseURL: baseURL!,
        path,
        file: 'src/lib/actions/inquiries.ts',
        name: 'deleteInquiryAttachmentAction',
        args: [target],
      });

    // Before the fix the owner prefix was the only check, so this went through.
    expect((await remove(submitted)).ok).toBe(false);
    // A file dropped from the compose form before submitting is still removable.
    expect((await remove(draft)).ok).toBe(true);
  });
});

test.describe('비공개 버킷 경로·메타데이터', () => {
  const INQUIRIES = 'src/lib/actions/inquiries.ts';
  let inquiryIds: string[] = [];
  let victimObject: string | undefined;

  test.afterEach(async () => {
    await prisma.inquiry.deleteMany({ where: { id: { in: inquiryIds } } });
    inquiryIds = [];
    if (victimObject) {
      await supabaseAdmin().storage.from('inquiry-attachments').remove([victimObject]);
      victimObject = undefined;
    }
  });

  test('`..`가 섞인 첨부 경로로는 남의 파일 서명 URL을 받을 수 없다', async ({
    browser,
    baseURL,
  }) => {
    // Supabase resolves `..` when signing, so `{me}/../{other}/{file}` opens the
    // other folder's object. A real object makes the old code return a URL.
    victimObject = `e2e-victim-${crypto.randomUUID()}/secret`;
    const uploaded = await supabaseAdmin()
      .storage.from('inquiry-attachments')
      .upload(victimObject, Buffer.from('%PDF-1.4 e2e'), { contentType: 'application/pdf' });
    expect(uploaded.error).toBeNull();
    const traversal = `${influencerId}/../${victimObject}`;
    // Stored directly: a row written before the fix, or by any other path.
    const inquiry = await prisma.inquiry.create({
      data: {
        authorId: influencerId,
        category: 'campaign_apply',
        title: 'E2E 경로 우회 확인',
        body: 'E2E',
        attachments: [{ path: traversal, name: 'x.pdf', size: 1, mimeType: 'application/pdf' }],
      },
      select: { id: true },
    });
    inquiryIds.push(inquiry.id);

    // The detail page renders the attachment list, which imports the URL action.
    const path = `/support/inquiry/${inquiry.id}`;
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    const signed = await callServerAction<Result>(ctx.request, {
      baseURL: baseURL!,
      path,
      file: INQUIRIES,
      name: 'createInquiryAttachmentUrlAction',
      args: [inquiry.id, traversal],
    });
    expect(signed.ok).toBe(false);
  });

  test('문의 첨부 메타데이터는 다시 만들어 저장하고, 길이 상한을 넘는 문의는 받지 않는다', async ({
    browser,
    baseURL,
  }) => {
    const path = '/support/inquiry';
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    const create = (input: Record<string, unknown>) =>
      callServerAction<Result & { id?: string }>(ctx.request, {
        baseURL: baseURL!,
        path,
        file: INQUIRIES,
        name: 'createInquiryAction',
        args: [{ category: 'campaign_apply', title: 'E2E 메타데이터', body: 'E2E', ...input }],
      });

    const good = `${influencerId}/e2e-meta-${crypto.randomUUID()}`;
    const created = await create({
      attachments: [
        // Breaks storage-watch's ::bigint cast when summed.
        { path: `${influencerId}/e2e-a`, name: 'a.png', size: '1e30', mimeType: 'image/png' },
        { path: `${influencerId}/../e2e-b/c`, name: 'b.png', size: 1, mimeType: 'image/png' },
        { path: good, name: 'n'.repeat(400), size: 10, mimeType: 'image/png', extra: 'x' },
      ],
    });
    expect(created.ok).toBe(true);
    inquiryIds.push(created.id!);
    const row = await prisma.inquiry.findUniqueOrThrow({ where: { id: created.id! } });
    expect(row.attachments).toEqual([
      { path: good, name: 'n'.repeat(255), size: 10, mimeType: 'image/png' },
    ]);

    const tooLong = await create({ body: 'x'.repeat(5001) });
    expect(tooLong.ok).toBe(false);
    if (tooLong.ok) inquiryIds.push(tooLong.id!);
  });
});

test.describe('체험 사진·영상 업로드 URL', () => {
  test.afterEach(async () => {
    await deleteApplicationsOf(influencerId);
  });

  test('리턴을 낼 지원건이 없으면 업로드 URL을 주지 않는다', async ({ browser, baseURL }) => {
    const app = await prisma.application.create({
      data: {
        campaignId: ALWAYS_OPEN_CAMPAIGN,
        influencerId,
        status: 'awaiting_return',
        visitDate: new Date(Date.now() - 2 * DAY),
        confirmedAt: new Date(),
        contentDueAt: new Date(Date.now() + 10 * DAY),
      },
      select: { id: true },
    });
    // The return form (and its upload action) only renders while awaiting a return.
    const path = `/me/applications/${app.id}`;
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    const request = () =>
      callServerAction<Result>(ctx.request, {
        baseURL: baseURL!,
        path,
        file: 'src/lib/actions/return-media.ts',
        name: 'createReturnMediaUploadUrlAction',
        args: [{ name: 'a.jpg', type: 'image/jpeg', size: 1024, kind: 'image' }],
      });

    expect((await request()).ok).toBe(true);
    await prisma.application.update({ where: { id: app.id }, data: { status: 'cancelled' } });
    // Before the fix any logged-in account got a 50MB signed upload URL.
    expect((await request()).ok).toBe(false);
  });
});

test.describe('체험 사진·영상 제출', () => {
  let uploaded: string | undefined;

  test.afterEach(async () => {
    await deleteApplicationsOf(influencerId);
    if (uploaded) await supabaseAdmin().storage.from('return-experience-media').remove([uploaded]);
    uploaded = undefined;
  });

  test('저장되는 크기·형식은 클라이언트 신고값이 아니라 실제 파일 값이다', async ({
    browser,
    baseURL,
  }) => {
    const app = await prisma.application.create({
      data: {
        campaignId: ALWAYS_OPEN_CAMPAIGN,
        influencerId,
        status: 'awaiting_return',
        visitDate: new Date(Date.now() - 2 * DAY),
        confirmedAt: new Date(),
        contentDueAt: new Date(Date.now() + 10 * DAY),
      },
      select: { id: true },
    });
    // A real 1x1 PNG, uploaded the way the browser does (straight to storage).
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    uploaded = `${influencerId}/${crypto.randomUUID()}`;
    const put = await supabaseAdmin()
      .storage.from('return-experience-media')
      .upload(uploaded, png, { contentType: 'image/png' });
    expect(put.error).toBeNull();
    const missing = `${influencerId}/${crypto.randomUUID()}`;

    const path = `/me/applications/${app.id}`;
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    const submit = (media: unknown[]) =>
      callServerAction<Result>(ctx.request, {
        baseURL: baseURL!,
        path,
        file: 'src/lib/actions/return-content.ts',
        name: 'submitReturnContentAction',
        args: [
          {
            applicationId: app.id,
            links: [{ url: 'https://blog.naver.com/e2e/media', bannerInserted: true }],
            media,
          },
        ],
      });

    // An object that was never uploaded is refused.
    expect(
      (await submit([{ path: missing, name: 'b.jpg', size: 10, mimeType: 'image/jpeg' }])).ok,
    ).toBe(false);
    // Declared as a 50-byte video; stored as what it really is.
    expect(
      (await submit([{ path: uploaded, name: 'a.mp4', size: 50, mimeType: 'video/mp4' }])).ok,
    ).toBe(true);
    const row = await prisma.returnContent.findUniqueOrThrow({ where: { applicationId: app.id } });
    expect(row.media).toEqual([
      { path: uploaded, name: 'a.mp4', size: png.length, mimeType: 'image/png' },
    ]);
  });
});

test.describe('카카오 전용 계정의 비밀번호', () => {
  // The suite's influencer stands in for a Kakao-only account: its password hash
  // is blanked in the dev DB and the same hash is written back afterwards.
  // Restoring through the admin API instead (updateUserById({ password })) ends
  // the account's sessions, and every later spec using its saved login fails.
  const KAKAO_ONLY_PHONE = `0106${String(Date.now()).slice(-7)}`;
  let savedHash: string | null = null;

  test.beforeEach(async () => {
    const [row] = await prisma.$queryRaw<{ pw: string | null }[]>`
      SELECT encrypted_password AS pw FROM auth.users WHERE id = ${influencerId}::uuid
    `;
    savedHash = row.pw;
    await prisma.$executeRaw`UPDATE auth.users SET encrypted_password = '' WHERE id = ${influencerId}::uuid`;
    await setProfilePhone(KAKAO_ONLY_PHONE);
  });

  test.afterEach(async () => {
    await prisma.$executeRaw`UPDATE auth.users SET encrypted_password = ${savedHash} WHERE id = ${influencerId}::uuid`;
    await setProfilePhone(null);
    await prisma.phoneVerification.deleteMany({ where: { phone: KAKAO_ONLY_PHONE } });
  });

  test('비밀번호를 만들 수 없고 계정 통합으로 안내된다', async ({ browser, baseURL }) => {
    const ctx = await contextAt(browser, INFLUENCER.storageState, '/change-password');
    const page = await ctx.newPage();
    await page.goto('/change-password');
    await expect(page.getByRole('link', { name: '계정 통합' })).toBeVisible();
    await expect(page.locator('#current-password')).toHaveCount(0);

    // Before the fix this set a password on the Kakao-only account directly.
    const changed = await callServerAction<Result>(ctx.request, {
      baseURL: baseURL!,
      path: '/change-password',
      file: 'src/lib/actions/password.ts',
      name: 'changePasswordAction',
      args: [{ currentPassword: '', newPassword: 'E2eKakaoNew2026!' }],
    });
    expect(changed.ok).toBe(false);
    const [row] = await prisma.$queryRaw<{ pw: string | null }[]>`
      SELECT encrypted_password AS pw FROM auth.users WHERE id = ${influencerId}::uuid
    `;
    expect(row.pw ?? '').toBe('');

    // 「비밀번호 찾기」 also stops before sending a code.
    const resetCtx = await browser.newContext({ baseURL, locale: 'ko-KR' });
    contexts.push(resetCtx);
    const warm = await resetCtx.newPage();
    await warm.goto('/reset-password');
    await warm.close();
    const profile = await prisma.profile.findUniqueOrThrow({ where: { id: influencerId } });
    const requested = await callServerAction<Result>(resetCtx.request, {
      baseURL: baseURL!,
      path: '/reset-password',
      file: 'src/lib/actions/phone-verification.ts',
      name: 'requestPhoneOtpForResetAction',
      args: [KAKAO_ONLY_PHONE, profile.email],
    });
    expect(requested.ok).toBe(false);
    expect(requested.error).toContain('계정 통합');
    expect(await prisma.phoneVerification.count({ where: { phone: KAKAO_ONLY_PHONE } })).toBe(0);
  });
});

test.describe('아이디 찾기·계정 통합 인증번호', () => {
  // E2E blanks the Aligo credentials, so a *registered* number's send fails here
  // and can't be compared directly; the unregistered side is what changed.
  const UNREGISTERED = `0104${String(Date.now()).slice(-7)}`;

  test.afterEach(async () => {
    await prisma.phoneVerification.deleteMany({ where: { phone: UNREGISTERED } });
  });

  test('가입되지 않은 번호도 「발송됨」으로 응답하고 재발송 대기가 똑같이 걸린다', async ({
    browser,
    baseURL,
  }) => {
    const ctx = await browser.newContext({ baseURL, locale: 'ko-KR' });
    contexts.push(ctx);
    const warm = await ctx.newPage();
    await warm.goto('/find-id');
    await expect(warm.getByText('가입된 번호로만')).toBeVisible();
    await warm.close();
    const request = () =>
      callServerAction<Result & { retryAfterSec?: number }>(ctx.request, {
        baseURL: baseURL!,
        path: '/find-id',
        file: 'src/lib/actions/phone-verification.ts',
        name: 'requestPhoneOtpForAccountAction',
        args: [UNREGISTERED],
      });

    // Before the fix: 「해당 번호로 가입된 계정을 찾을 수 없습니다」.
    expect(await request()).toEqual({ ok: true });
    // Claimed like a real send, so the cooldown and daily limit count it too —
    // otherwise a second request would tell the two apart again.
    const again = await request();
    expect(again.ok).toBe(false);
    expect(again.retryAfterSec).toBeGreaterThan(0);
    expect(await prisma.phoneVerification.count({ where: { phone: UNREGISTERED } })).toBe(1);
  });
});
