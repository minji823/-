// Accounts the E2E suite owns. Separate from the demo accounts
// (prisma/sql/test_accounts.ts) because those are handed out for demos —
// the suite rewrites its accounts' data on every run.

export interface E2EAccount {
  key: 'admin' | 'influencer';
  email: string;
  password: string;
  name: string;
  role: 'admin' | 'influencer';
  // Saved login state (cookies) — global-setup writes it, specs load it.
  storageState: string;
}

export const E2E_PASSWORD = 'E2eLocalOnly2026!';

export const ADMIN: E2EAccount = {
  key: 'admin',
  email: 'e2e-admin@example.com',
  password: E2E_PASSWORD,
  name: 'E2E 관리자',
  role: 'admin',
  storageState: 'e2e/.auth/admin.json',
};

export const INFLUENCER: E2EAccount = {
  key: 'influencer',
  email: 'e2e-influencer@example.com',
  password: E2E_PASSWORD,
  name: 'E2E 인플루언서',
  role: 'influencer',
  storageState: 'e2e/.auth/influencer.json',
};

export const ACCOUNTS = [ADMIN, INFLUENCER] as const;
