import { expect, test } from '@playwright/test';

import { safeRedirectPath } from '../src/lib/http/safe-redirect';
import { INFLUENCER } from './support/accounts';
import { prisma } from './support/db';

// Regression guards for two injection bugs found in the 2026-11 security review.

test.afterAll(async () => {
  await prisma.$disconnect();
});

test.describe('JSON-LD 구조화 데이터', () => {
  // A brand-authored title that tries to close the ld+json <script> and open
  // its own. Before the fix JSON.stringify left `<` as-is, so this ran on the
  // public detail page (CSP allows 'unsafe-inline').
  const PAYLOAD = '</script><script>window.__jsonLdXss=1</script>';
  let campaign: { id: string; titleKo: string };

  test.beforeAll(async () => {
    campaign = await prisma.campaign.findFirstOrThrow({
      where: { deletedAt: null, isVisible: true, status: 'active' },
      select: { id: true, titleKo: true },
      orderBy: { createdAt: 'asc' },
    });
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { titleKo: campaign.titleKo + PAYLOAD },
    });
  });

  test.afterAll(async () => {
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { titleKo: campaign.titleKo },
    });
  });

  test('캠페인 제목에 넣은 스크립트가 실행되지 않고 데이터로만 남는다', async ({ page }) => {
    await page.goto(`/campaigns/${campaign.id}`);

    expect(await page.evaluate(() => '__jsonLdXss' in window)).toBe(false);

    // The title still round-trips intact through the escaped JSON.
    const blocks = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((els) => els.map((el) => el.textContent ?? ''));
    const breadcrumb = blocks
      .map((text) => JSON.parse(text) as { '@type'?: string; itemListElement?: { name: string }[] })
      .find((ld) => ld['@type'] === 'BreadcrumbList');
    expect(breadcrumb?.itemListElement?.at(-1)?.name).toBe(campaign.titleKo + PAYLOAD);
  });
});

test.describe('로그인 후 이동 경로', () => {
  test('외부로 빠지는 경로는 기본값으로 바꾸고 내부 경로는 그대로 둔다', () => {
    // URL parsers drop tab/CR/LF and read `\` as `/`, so these all used to
    // resolve to evil.com despite starting with a single `/`.
    for (const external of [
      '/\t/evil.com',
      '/\n/evil.com',
      '/\r/evil.com',
      '/\\evil.com',
      '//evil.com',
      'https://evil.com',
    ]) {
      expect(safeRedirectPath(external), JSON.stringify(external)).toBe('/');
    }
    for (const internal of [
      '/me',
      '/me/applications/abc?tab=1#x',
      '/search?q=%ED%91%B8%EA%BE%B8',
    ]) {
      expect(safeRedirectPath(internal)).toBe(internal);
    }
  });

  test.describe('로그인 상태', () => {
    test.use({ storageState: INFLUENCER.storageState });

    test('로그인 화면의 redirect로 외부 사이트에 보낼 수 없다', async ({ page, baseURL }) => {
      // proxy.ts bounces a logged-in user off /login to ?redirect= — the
      // reported exploit. Read the Location instead of following it.
      const res = await page.request.get('/login?redirect=%2F%09%2Fevil.com', { maxRedirects: 0 });
      expect(res.status()).toBeGreaterThanOrEqual(300);
      expect(res.status()).toBeLessThan(400);
      const target = new URL(res.headers()['location'] ?? '', baseURL);
      expect(target.host).toBe(new URL(baseURL!).host);
    });
  });
});
