import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';

// E2E runs against a local/dev Supabase project only (.env.local). Test workers
// use these values directly for fixtures (Prisma, Supabase admin API). The
// suite creates accounts and rewrites rows freely, so never point .env.local
// at the public demo database.
process.loadEnvFile('.env.local');

export const E2E_PORT = 4100;
const baseURL = `http://localhost:${E2E_PORT}`;

// The E2E server must not reach anything outside the dev DB/storage: no
// alimtalk to real phones, no Lark cards, no Google Sheets rows, no GA hits.
// Blank strings win over .env.local (Next only fills keys that are undefined),
// and every sender already treats a missing key as "skip" or a logged failure.
// Matching by prefix keeps newly added templates/channels covered.
const EXTERNAL_PREFIXES = [
  'ALIGO_',
  'LARK_',
  'GOOGLE_SHEETS_',
  'RETURN_SHEET_',
  'RESERVATION_SHEET_',
];
const blanked = Object.fromEntries(
  Object.keys(parseEnv(readFileSync('.env.local', 'utf8')))
    .filter(
      (key) => EXTERNAL_PREFIXES.some((p) => key.startsWith(p)) || key === 'GA_MEASUREMENT_ID',
    )
    .map((key) => [key, '']),
);

export default defineConfig({
  testDir: './e2e',
  // Specs share one dev DB and one pair of accounts — run them one at a time.
  fullyParallel: false,
  workers: 1,
  // First hit on a route compiles it in dev mode, which can take a while.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Own server next to the developer's `pnpm dev` (4000): separate port and
    // build dir (next.config.ts E2E_DIST_DIR), external senders blanked above.
    command: `next dev --turbopack -p ${E2E_PORT}`,
    url: `${baseURL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { ...blanked, E2E_DIST_DIR: '.next/e2e' },
  },
});
