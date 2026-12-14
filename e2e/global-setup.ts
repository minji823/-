import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium, type FullConfig } from '@playwright/test';

import { ACCOUNTS, type E2EAccount } from './support/accounts';
import { deleteApplicationsOf, prisma, provisionAccount } from './support/db';

// Runs once before the suite: make sure the E2E accounts exist with known
// passwords, clear what the previous run left behind, and log each account in
// once so specs start authenticated (storageState) instead of logging in per test.
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const browser = await chromium.launch();
  try {
    for (const account of ACCOUNTS) {
      const id = await provisionAccount(account);
      if (account.role === 'influencer') await deleteApplicationsOf(id);
      await saveLogin(browser, baseURL, account);
    }
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
}

async function saveLogin(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  baseURL: string,
  account: E2EAccount,
) {
  const context = await browser.newContext({ baseURL, locale: 'ko-KR' });
  const page = await context.newPage();
  const loginPath = account.role === 'admin' ? '/admin/login' : '/login';
  await page.goto(loginPath);
  await page.locator('#email').fill(account.email);
  await page.locator('#password').fill(account.password);
  await page.locator('#password').press('Enter');
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });
  mkdirSync(dirname(account.storageState), { recursive: true });
  await context.storageState({ path: account.storageState });
  await context.close();
}
