import { PrismaClient } from '@prisma/client';
import { createClient } from '@supabase/supabase-js';

import type { E2EAccount } from './accounts';

// Fixture access to the dev DB. playwright.config.ts has already loaded
// .env.local (and refused production) before any spec imports this.
export const prisma = new PrismaClient();

export function supabaseAdmin() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('E2E: SUPABASE_URL / SUPABASE_SECRET_KEY가 없습니다.');
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

// Create the account if missing, otherwise reset it to a known state. Mirrors
// prisma/sql/test_accounts.ts, plus termsAgreedAt so the consent gate doesn't
// block influencer pages.
export async function provisionAccount(account: E2EAccount): Promise<string> {
  const supabase = supabaseAdmin();
  const { data: list, error: listError } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (listError) throw listError;
  // role/onboarded are granted by the profile upsert below, not metadata — the
  // profile trigger ignores them there (user-writable).
  const metadata = { name: account.name };

  let userId = list.users.find((u) => u.email === account.email)?.id;
  if (userId) {
    const { error } = await supabase.auth.admin.updateUserById(userId, {
      password: account.password,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (error) throw error;
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      email: account.email,
      password: account.password,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (error) throw error;
    userId = data.user.id;
  }

  const fields = {
    email: account.email,
    name: account.name,
    role: account.role,
    onboarded: true,
    termsAgreedAt: new Date(),
  };
  await prisma.profile.upsert({
    where: { id: userId },
    update: fields,
    create: { id: userId, ...fields },
  });
  // Admin applicant lists skip applications whose profile has no Influencer
  // extension (applicant-view.ts), so an influencer without it is invisible there.
  if (account.role === 'influencer') {
    await prisma.influencer.upsert({ where: { id: userId }, update: {}, create: { id: userId } });
  }
  return userId;
}

export async function profileIdOf(account: E2EAccount): Promise<string> {
  const profile = await prisma.profile.findFirstOrThrow({
    where: { email: account.email },
    select: { id: true },
  });
  return profile.id;
}

// Every child of Application cascades, so deleting the rows is enough.
export async function deleteApplicationsOf(influencerId: string): Promise<void> {
  await prisma.application.deleteMany({ where: { influencerId } });
}
