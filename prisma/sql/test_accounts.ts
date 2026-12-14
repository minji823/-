// Provisions the fixed demo accounts (src/lib/demo-accounts.ts), one per role.
// Idempotent — re-run after `db:reset` or whenever you want the passwords back
// to defaults.
//
// What this script does for each account:
//   1. Look it up by email via auth.admin.listUsers
//   2. If absent — create with email_confirm: true (no email link needed).
//      The profile trigger materializes public.profiles as an un-onboarded
//      influencer; it never reads role/onboarded from metadata (user-writable).
//   3. If present — reset the password back to the documented default
//      and refresh metadata.
//   4. Upsert public.profiles role/onboarded — this is what grants the role.
//
// Run via: pnpm db:bootstrap:accounts

import { PrismaClient } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';

import { DEMO_ACCOUNTS, type DemoAccount } from '../../src/lib/demo-accounts';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY;

if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SECRET_KEY in env.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const prisma = new PrismaClient();

const ACCOUNTS: DemoAccount[] = DEMO_ACCOUNTS;

async function findUserByEmail(email: string): Promise<string | null> {
  // listUsers is paginated; for a low-volume dev DB this single page is fine.
  // If volume grows, switch to a per-email scan or a direct auth.users query.
  const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email === email)?.id ?? null;
}

async function provision(account: DemoAccount): Promise<void> {
  const existingId = await findUserByEmail(account.email);

  let userId: string;
  if (existingId) {
    const { error } = await supabase.auth.admin.updateUserById(existingId, {
      password: account.password,
      email_confirm: true,
      user_metadata: { name: account.name },
    });
    if (error) throw error;
    userId = existingId;
    console.log(`✓ ${account.email} — refreshed`);
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      // A fixed id lets the brand account take over a seeded brand.
      ...(account.id ? { id: account.id } : {}),
      email: account.email,
      password: account.password,
      email_confirm: true,
      user_metadata: { name: account.name },
    });
    if (error) throw error;
    userId = data.user.id;
    console.log(`✓ ${account.email} — created`);
  }

  // The auth.users INSERT trigger only creates an un-onboarded influencer;
  // this upsert grants the role (and converges hand-edited rows on re-run).
  await prisma.profile.upsert({
    where: { id: userId },
    update: {
      email: account.email,
      name: account.name,
      role: account.role,
      onboarded: true,
    },
    create: {
      id: userId,
      email: account.email,
      name: account.name,
      role: account.role,
      onboarded: true,
    },
  });
}

async function main() {
  for (const account of ACCOUNTS) {
    await provision(account);
  }
  console.log('\nTest accounts ready:');
  for (const a of ACCOUNTS) {
    console.log(`  ${a.role.padEnd(11)} ${a.email}  /  ${a.password}`);
  }
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
