'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';

import { getCurrentProfile } from '@/lib/auth';
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from '@/lib/i18n/config';
import { prisma } from '@/lib/prisma';

// Persist the chosen UI locale and re-render the whole tree so server components
// pick up the new messages. Writes the NEXT_LOCALE cookie (drives next-intl) and,
// for logged-in users, Profile.locale — the source of truth that gets restored
// into the cookie on their next login (see login/auth-callback).
export async function setLocaleAction(locale: Locale): Promise<void> {
  const value: Locale = isLocale(locale) ? locale : DEFAULT_LOCALE;
  const store = await cookies();
  store.set(LOCALE_COOKIE, value, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365, // 1 year
    sameSite: 'lax',
  });

  const profile = await getCurrentProfile();
  if (profile && profile.locale !== value) {
    // Best-effort — a persistence failure shouldn't block the UI switch.
    await prisma.profile
      .update({ where: { id: profile.id }, data: { locale: value } })
      .catch(() => {
        /* ignore */
      });
  }

  revalidatePath('/', 'layout');
}
