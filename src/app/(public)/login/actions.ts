'use server';

import { getTranslations } from 'next-intl/server';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect, RedirectType } from 'next/navigation';

import { findDemoAccount } from '@/lib/demo-accounts';
import { safeRedirectPath } from '@/lib/http/safe-redirect';
import { LOCALE_COOKIE } from '@/lib/i18n/config';
import { prisma } from '@/lib/prisma';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export type LoginResult = { ok: true } | { ok: false; error: string };

export async function loginAction(formData: FormData): Promise<LoginResult> {
  const t = await getTranslations();
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const redirectTo = safeRedirectPath(String(formData.get('redirect') ?? '/'));

  if (!email || !password) {
    return { ok: false, error: t('login.errorMissingCredentials') };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { ok: false, error: t('login.errorInvalidCredentials') };
  }

  // Restore the user's saved UI language into the cookie so their preference
  // follows them across devices/sessions.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    const p = await prisma.profile.findUnique({ where: { id: user.id }, select: { locale: true } });
    if (p) {
      (await cookies()).set(LOCALE_COOKIE, p.locale, {
        path: '/',
        maxAge: 60 * 60 * 24 * 365,
        sameSite: 'lax',
      });
    }
  }

  revalidatePath('/', 'layout');
  // replace so pressing "back" after login doesn't land on the login page again.
  redirect(redirectTo, RedirectType.replace);
}

// One-click sign-in with a fixed demo account. The role picks the account on the
// server, so the client never sends credentials.
export async function demoLoginAction(role: string): Promise<LoginResult> {
  const account = findDemoAccount(role);
  if (!account) return { ok: false, error: '알 수 없는 데모 계정입니다.' };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: account.email,
    password: account.password,
  });
  if (error) {
    return {
      ok: false,
      error: '데모 계정으로 로그인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    };
  }

  revalidatePath('/', 'layout');
  redirect(account.landing, RedirectType.replace);
}
