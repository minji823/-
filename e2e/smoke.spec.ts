import { expect, test } from '@playwright/test';

import { ADMIN, INFLUENCER } from './support/accounts';

// Proves the harness itself: the E2E server is up and both saved logins work.

test.describe('관리자', () => {
  test.use({ storageState: ADMIN.storageState });

  test('어드민 신청 목록에 들어갈 수 있다', async ({ page }) => {
    await page.goto('/admin/applications');
    await expect(page).toHaveURL(/\/admin\/applications/);
    await expect(page.locator('table')).toBeVisible();
  });
});

test.describe('인플루언서', () => {
  test.use({ storageState: INFLUENCER.storageState });

  test('마이페이지에 들어갈 수 있다', async ({ page }) => {
    await page.goto('/me');
    await expect(page).toHaveURL(/\/me/);
  });
});
