// Fixed demo accounts, one per role. The passwords are public on purpose: the
// login page signs visitors in with one click, and the README lists them.
// prisma/sql/test_accounts.ts provisions these, and the demo data is reset
// periodically, so anything a visitor changes is temporary.

export type DemoRole = 'admin' | 'brand' | 'influencer';

export interface DemoAccount {
  role: DemoRole;
  email: string;
  password: string;
  name: string;
  // Fixed profile id. The brand account takes over a seeded brand so its
  // campaigns and applicants come with it (see prisma/seed.ts).
  id?: string;
  // Where the account lands right after signing in.
  landing: string;
  label: string;
  description: string;
}

export const DEMO_PASSWORD = 'CampaignHubDemo2026!';

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    role: 'admin',
    email: 'demo-admin@example.com',
    password: DEMO_PASSWORD,
    name: '데모 관리자',
    landing: '/admin/dashboard',
    label: '관리자',
    description: '캠페인 등록·지원자 선정·리턴 검수',
  },
  {
    role: 'brand',
    email: 'demo-brand@example.com',
    password: DEMO_PASSWORD,
    name: '데모 입점사 (비나투어스)',
    id: '00000000-0000-0000-0000-000000000010',
    landing: '/brand',
    label: '입점사',
    description: '내 캠페인과 지원자 현황 확인',
  },
  {
    role: 'influencer',
    email: 'demo-influencer@example.com',
    password: DEMO_PASSWORD,
    name: '데모 인플루언서',
    landing: '/',
    label: '인플루언서',
    description: '캠페인 신청·일정 확정·콘텐츠 제출',
  },
];

export function findDemoAccount(role: string): DemoAccount | undefined {
  return DEMO_ACCOUNTS.find((a) => a.role === role);
}

export function isDemoAccountEmail(email: string | null | undefined): boolean {
  return !!email && DEMO_ACCOUNTS.some((a) => a.email === email);
}
