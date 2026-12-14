import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import type { ApplicationStatus } from '@prisma/client';

import { ADMIN, INFLUENCER } from './support/accounts';
import { deleteApplicationsOf, prisma, profileIdOf } from './support/db';
import { seededCampaignId } from './support/return-fixtures';
import { callServerAction } from './support/server-action';

// Concurrent requests against one application (2026-11 security review).
// Every status-changing action used to read the status, check it, then write
// unconditionally — so two requests that both read the old status both went
// through: double manner penalties, a cancelled application revived by a
// late return submission, and so on. Each scenario fires the competing
// requests at once and checks that exactly one wins and the records agree.

const DAY = 24 * 60 * 60 * 1000;
const CHANGES = 'src/lib/actions/application-changes.ts';
const STATUS = 'src/lib/actions/application-status.ts';
const RETURN = 'src/lib/actions/return-content.ts';

type Result = { ok: boolean; error?: string };

let influencerId: string;
let originalScore: number;
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  influencerId = await profileIdOf(INFLUENCER);
  originalScore = (await prisma.influencer.findUniqueOrThrow({ where: { id: influencerId } }))
    .mannerScore;
});

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  await deleteApplicationsOf(influencerId);
  await prisma.influencer.update({
    where: { id: influencerId },
    data: { mannerScore: originalScore },
  });
});

test.afterAll(async () => {
  await prisma.$disconnect();
});

// A context logged in as `storageState` that has compiled `warmPath`, so the
// actions that page imports are in the action manifest.
async function contextAt(browser: Browser, storageState: string, warmPath: string) {
  const context = await browser.newContext({ storageState });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(warmPath);
  await page.close();
  return context;
}

async function createApplication(status: ApplicationStatus) {
  const campaignId = await seededCampaignId('sponsorship');
  // Far enough out that the 3-day self-service cutoff doesn't apply.
  return prisma.application.create({
    data: {
      campaignId,
      influencerId,
      status,
      visitDate: new Date(Date.now() + 20 * DAY),
      ...(status === 'awaiting_return' ? { contentDueAt: new Date(Date.now() + 10 * DAY) } : {}),
      ...(status === 'cancelled' || status === 'selected' ? {} : { confirmedAt: new Date() }),
    },
    select: { id: true, campaignId: true },
  });
}

async function setScore(score: number) {
  await prisma.influencer.update({ where: { id: influencerId }, data: { mannerScore: score } });
}
async function score() {
  return (await prisma.influencer.findUniqueOrThrow({ where: { id: influencerId } })).mannerScore;
}
const okCount = (results: Result[]) => results.filter((r) => r.ok).length;

test('같은 참여 취소를 동시에 두 번 보내도 한 번만 처리되고 감점도 한 번이다', async ({
  browser,
  baseURL,
}) => {
  await setScore(80);
  const app = await createApplication('selected');
  const path = `/me/applications/${app.id}`;
  const ctx = await contextAt(browser, INFLUENCER.storageState, path);
  const cancel = () =>
    callServerAction<Result>(ctx.request, {
      baseURL: baseURL!,
      path,
      file: CHANGES,
      name: 'cancelConfirmedApplicationAction',
      args: [{ applicationId: app.id, reason: 'E2E 동시 취소' }],
    });

  const results = await Promise.all([cancel(), cancel()]);

  expect(okCount(results)).toBe(1);
  expect(await score()).toBe(75);
  expect(
    await prisma.applicationChange.count({
      where: { applicationId: app.id, type: 'participation_cancel' },
    }),
  ).toBe(1);
});

test('관리자 취소와 리턴 제출이 겹치면 한쪽만 반영되고 상태와 기록이 어긋나지 않는다', async ({
  browser,
  baseURL,
}) => {
  const app = await createApplication('awaiting_return');
  const mePath = `/me/applications/${app.id}`;
  const adminPath = `/admin/applicants/${app.campaignId}`;
  const influencer = await contextAt(browser, INFLUENCER.storageState, mePath);
  const admin = await contextAt(browser, ADMIN.storageState, adminPath);

  const results = await Promise.all([
    callServerAction<Result>(admin.request, {
      baseURL: baseURL!,
      path: adminPath,
      file: STATUS,
      name: 'transitionApplicationAction',
      args: [{ applicationId: app.id, to: 'cancelled' }],
    }),
    callServerAction<Result>(influencer.request, {
      baseURL: baseURL!,
      path: mePath,
      file: RETURN,
      name: 'submitReturnContentAction',
      args: [
        {
          applicationId: app.id,
          links: [{ url: 'https://blog.naver.com/e2e/race', bannerInserted: true }],
        },
      ],
    }),
  ]);

  expect(okCount(results)).toBe(1);
  const final = await prisma.application.findUniqueOrThrow({
    where: { id: app.id },
    select: { status: true, returnContent: { select: { id: true } } },
  });
  const adminCancels = await prisma.applicationChange.count({
    where: { applicationId: app.id, type: 'admin_cancel' },
  });
  if (final.status === 'cancelled') {
    // The cancel won: the submission must not have left a return behind.
    expect(final.returnContent).toBeNull();
    expect(adminCancels).toBe(1);
  } else {
    // The submission won: no cancellation record for an application in review.
    expect(final.status).toBe('under_review');
    expect(adminCancels).toBe(0);
  }
});

test('같은 취소 철회를 동시에 두 번 보내도 감점 복구는 한 번이다', async ({ browser, baseURL }) => {
  await setScore(75);
  const app = await createApplication('cancelled');
  // The ledger row a self-cancel from `selected` leaves (applied delta -5).
  await prisma.applicationChange.create({
    data: {
      applicationId: app.id,
      type: 'participation_cancel',
      status: 'approved',
      before: { status: 'selected', visitDate: '2030-01-01', applicantTime: null },
      reason: 'E2E',
      mannerDelta: -5,
    },
  });
  const adminPath = `/admin/applicants/${app.campaignId}`;
  const admin = await contextAt(browser, ADMIN.storageState, adminPath);
  const revert = () =>
    callServerAction<Result>(admin.request, {
      baseURL: baseURL!,
      path: adminPath,
      file: CHANGES,
      name: 'revertTerminalStatusAction',
      // force: the seeded campaign may already be full; capacity isn't under test.
      args: [{ applicationId: app.id, force: true }],
    });

  const results = await Promise.all([revert(), revert()]);

  expect(okCount(results)).toBe(1);
  expect(await score()).toBe(80);
  expect(
    await prisma.applicationChange.count({
      where: { applicationId: app.id, type: 'cancel_revert' },
    }),
  ).toBe(1);
});

test.describe('확정정보 검토 — 본 답변에만 판정', () => {
  async function createUnderConfirmationReview(answersAt: Date | null) {
    const campaignId = await seededCampaignId('sponsorship');
    return prisma.application.create({
      data: {
        campaignId,
        influencerId,
        status: 'confirmation_review',
        visitDate: new Date(Date.now() + 20 * DAY),
        confirmedAt: new Date(),
        confirmationAnswers: [],
        confirmationAnswersAt: answersAt,
        confirmationReviewStatus: 'submitted',
      },
      select: { id: true, campaignId: true },
    });
  }

  test('관리자가 연 사이 제출자가 확정 정보를 고치면 승인·재제출 요청이 거절된다', async ({
    browser,
    baseURL,
  }) => {
    const app = await createUnderConfirmationReview(new Date(Date.now() - DAY));
    const mePath = `/me/applications/${app.id}`;
    const adminPath = `/admin/applicants/${app.campaignId}`;
    const influencer = await contextAt(browser, INFLUENCER.storageState, mePath);
    const admin = await contextAt(browser, ADMIN.storageState, adminPath);

    // The version the admin's review dialog was opened with.
    const seen = (
      await prisma.application.findUniqueOrThrow({ where: { id: app.id } })
    ).confirmationAnswersAt!.toISOString();

    const edited = await callServerAction<Result>(influencer.request, {
      baseURL: baseURL!,
      path: mePath,
      file: CHANGES,
      name: 'updateConfirmationAnswersAction',
      args: [{ applicationId: app.id, confirmationAnswers: [] }],
    });
    expect(edited.ok).toBe(true);

    const review = (decision: 'approve' | 'reject', expectedAnswersAt: string | null) =>
      callServerAction<Result & { stale?: boolean }>(admin.request, {
        baseURL: baseURL!,
        path: adminPath,
        file: STATUS,
        name: 'reviewConfirmationAnswersAction',
        args: [{ applicationId: app.id, decision, reviewNote: 'E2E 사유', expectedAnswersAt }],
      });

    // Before the fix both of these went through on answers the admin never saw.
    expect(await review('approve', seen)).toMatchObject({ ok: false, stale: true });
    expect(await review('reject', seen)).toMatchObject({ ok: false, stale: true });
    expect((await prisma.application.findUniqueOrThrow({ where: { id: app.id } })).status).toBe(
      'confirmation_review',
    );

    // Reopened dialog → current version → the decision lands.
    const current = (
      await prisma.application.findUniqueOrThrow({ where: { id: app.id } })
    ).confirmationAnswersAt!.toISOString();
    expect((await review('approve', current)).ok).toBe(true);
    expect((await prisma.application.findUniqueOrThrow({ where: { id: app.id } })).status).toBe(
      'confirmed',
    );
  });

  test('답변 버전이 없는 기존 건도 그대로 검토할 수 있다', async ({ browser, baseURL }) => {
    const app = await createUnderConfirmationReview(null);
    const adminPath = `/admin/applicants/${app.campaignId}`;
    const admin = await contextAt(browser, ADMIN.storageState, adminPath);

    const result = await callServerAction<Result>(admin.request, {
      baseURL: baseURL!,
      path: adminPath,
      file: STATUS,
      name: 'reviewConfirmationAnswersAction',
      args: [{ applicationId: app.id, decision: 'approve', expectedAnswersAt: null }],
    });
    expect(result.ok).toBe(true);
  });
});

test.describe('일정 변경 요청', () => {
  // A date the seeded campaign accepts: inside its visit period, not blocked,
  // past the 3-day self-service cutoff and the 4-day application floor.
  async function validDates(campaignId: string, count: number): Promise<string[]> {
    const c = await prisma.campaign.findUniqueOrThrow({
      where: { id: campaignId },
      select: { visitPeriodStartAt: true, visitPeriodEndAt: true, visitBlockedDates: true },
    });
    const start = c.visitPeriodStartAt?.toISOString().slice(0, 10);
    const end = c.visitPeriodEndAt?.toISOString().slice(0, 10);
    const blocked = new Set(
      (c.visitBlockedDates as unknown as string[] | null)?.map((d) => String(d).slice(0, 10)) ?? [],
    );
    const out: string[] = [];
    for (let i = 10; i < 400 && out.length < count; i++) {
      const d = new Date(Date.now() + i * DAY).toISOString().slice(0, 10);
      if ((start && d < start) || (end && d > end) || blocked.has(d)) continue;
      out.push(d);
    }
    if (out.length < count) throw new Error('E2E: 시드 캠페인에 고를 수 있는 날짜가 부족합니다.');
    return out;
  }

  async function selectedApplication() {
    const campaignId = await seededCampaignId('sponsorship');
    const [current, next] = await validDates(campaignId, 2);
    const app = await prisma.application.create({
      data: { campaignId, influencerId, status: 'selected', visitDate: new Date(current) },
      select: { id: true, campaignId: true },
    });
    return { app, next };
  }

  test('같은 일정 변경 요청을 동시에 두 번 보내도 대기 요청은 하나만 생긴다', async ({
    browser,
    baseURL,
  }) => {
    const { app, next } = await selectedApplication();
    const path = `/me/applications/${app.id}`;
    const ctx = await contextAt(browser, INFLUENCER.storageState, path);
    await (async () => {
      const page = await ctx.newPage();
      await page.goto('/me');
      await page.close();
    })();
    const request = () =>
      callServerAction<Result>(ctx.request, {
        baseURL: baseURL!,
        path: '/me',
        file: CHANGES,
        name: 'requestScheduleChangeAction',
        args: [{ applicationId: app.id, visitDate: next, applicantTime: '14:00', reason: 'E2E' }],
      });

    const results = await Promise.all([request(), request()]);

    expect(okCount(results)).toBe(1);
    expect(
      await prisma.applicationChange.count({
        where: { applicationId: app.id, type: 'schedule_change_request', status: 'pending' },
      }),
    ).toBe(1);
  });

  test('같은 요청에 승인과 거절이 겹치면 한쪽만 반영된다', async ({ browser, baseURL }) => {
    const { app, next } = await selectedApplication();
    const change = await prisma.applicationChange.create({
      data: {
        applicationId: app.id,
        type: 'schedule_change_request',
        status: 'pending',
        after: { visitDate: next, applicantTime: null },
        reason: 'E2E',
        requestedByInfluencer: true,
      },
      select: { id: true },
    });
    const adminPath = `/admin/applicants/${app.campaignId}`;
    const admin = await contextAt(browser, ADMIN.storageState, adminPath);
    const call = (name: string, args: unknown[]) =>
      callServerAction<Result>(admin.request, {
        baseURL: baseURL!,
        path: adminPath,
        file: CHANGES,
        name,
        args,
      });

    const [approved, rejected] = await Promise.all([
      call('approveScheduleChangeAction', [{ changeId: change.id, visitDate: next }]),
      call('rejectScheduleChangeAction', [{ changeId: change.id, rejectReason: 'E2E 거절' }]),
    ]);

    // Before the fix both returned ok and both alimtalks went out.
    expect(okCount([approved, rejected])).toBe(1);
    const final = await prisma.applicationChange.findUniqueOrThrow({ where: { id: change.id } });
    expect(final.status).toBe(approved.ok ? 'approved' : 'rejected');
  });
});
