'use server';

import { revalidatePath } from 'next/cache';
import { redirect, RedirectType } from 'next/navigation';

import { safeRedirectPath } from '@/lib/http/safe-redirect';
import { prisma } from '@/lib/prisma';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export type AdminLoginResult = { ok: true } | { ok: false; error: string };

// Email/password login dedicated to the admin host. Differs from the
// public loginAction in one way: it also enforces that the authenticated
// profile actually has role='admin' before letting the session stand —
// non-admins who happen to know admin credentials get bounced. This is
// belt-and-suspenders on top of requireAdmin in admin pages.
export async function adminLoginAction(formData: FormData): Promise<AdminLoginResult> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const redirectTo = safeRedirectPath(
    String(formData.get('redirect') ?? '/admin/dashboard'),
    '/admin/dashboard',
  );

  if (!email || !password) {
    return { ok: false, error: '이메일과 비밀번호를 입력해주세요.' };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data.user) {
    return { ok: false, error: '이메일 또는 비밀번호가 올바르지 않습니다.' };
  }

  const profile = await prisma.profile.findUnique({
    where: { id: data.user.id },
    select: { role: true },
  });

  if (profile?.role !== 'admin') {
    // Reject non-admin login on the admin host. Sign them back out so
    // they don't end up with a half-valid session here.
    await supabase.auth.signOut();
    return { ok: false, error: '관리자 권한이 없는 계정입니다.' };
  }

  revalidatePath('/', 'layout');
  redirect(redirectTo, RedirectType.replace);
}
