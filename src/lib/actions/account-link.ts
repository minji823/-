'use server';

import { hasPasswordLogin } from '@/lib/auth/account-kind';
import { clearPhoneVerifications, isPhoneVerified } from '@/lib/auth/phone-verification';
import { EMAIL_REGEX, isSyntheticEmail } from '@/lib/email';
import { isValidKoreanMobile, normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient, createSupabaseServerClient } from '@/lib/supabase/server';

export type LinkTargetResult =
  | { ok: true; prefillEmail: string | null }
  | { ok: false; error: string };

// OTP 인증 후 통합 대상(카카오 전용) 계정 검증 + 이메일 프리필값 조회.
// 카카오가 제공한 실제 이메일이 있으면 그 값을 기본값으로 채워준다(편집 가능).
// 이미 비밀번호가 있는 계정이면 통합 대상이 아니므로 거절.
export async function getLinkTargetAction(rawPhone: string): Promise<LinkTargetResult> {
  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: '휴대폰 번호 형식이 올바르지 않습니다.' };
  }
  if (!(await isPhoneVerified(phone))) {
    return { ok: false, error: '휴대폰 인증을 먼저 완료해주세요.' };
  }

  const owner = await prisma.profile.findFirst({
    where: { phone, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!owner) {
    return { ok: false, error: '해당 번호로 가입된 계정을 찾을 수 없습니다.' };
  }
  if (await hasPasswordLogin(owner.id)) {
    return {
      ok: false,
      error:
        '이미 이메일로 로그인할 수 있는 계정입니다. 로그인 또는 비밀번호 재설정을 이용해주세요.',
    };
  }

  const hasRealEmail = !isSyntheticEmail(owner.email);
  return { ok: true, prefillEmail: hasRealEmail ? owner.email : null };
}

// 통합 폼 라이브 이메일 중복 검사. 대상(카카오) 계정 자신은 제외 — 자기 카카오
// 이메일을 그대로 두는 건 중복이 아니다. profiles + auth.users 양쪽 확인
// (signup의 checkEmailDuplicateAction과 동일 취지, owner 제외만 추가).
export async function checkLinkEmailDuplicateAction(
  rawEmail: string,
  rawPhone: string,
): Promise<boolean> {
  const email = rawEmail.trim();
  if (!email) return false;
  const phone = normalizePhone(rawPhone);
  const owner = await prisma.profile.findFirst({
    where: { phone, deletedAt: null },
    select: { id: true },
  });
  if (!owner) return false;

  const [profileMatch, authRows] = await Promise.all([
    prisma.profile.findFirst({
      where: { email: { equals: email, mode: 'insensitive' }, NOT: { id: owner.id } },
      select: { id: true },
    }),
    prisma.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM auth.users WHERE lower(email) = lower(${email}) AND id <> ${owner.id}::uuid
      ) AS "exists"
    `,
  ]);
  return !!profileMatch || (authRows[0]?.exists ?? false);
}

export type LinkResult = { ok: true } | { ok: false; error: string };

// 소셜(카카오)로만 가입한 계정에 이메일+비밀번호 로그인 수단을 추가한다. 동일
// 전화번호로 "일반 가입"을 시도한 사용자를 새 계정 생성 대신 기존 계정에 통합.
// 전화번호 OTP 인증이 소유 증명이므로 타인 계정 탈취를 막는다. 이후 사용자는
// 카카오/이메일 양쪽으로 같은 계정에 로그인할 수 있다.
// 이메일은 사용자가 자유롭게 지정(카카오 이메일 프리필). 대상 계정 제외 중복
// 검사 후 email+password를 설정한다.
export async function addPasswordCredentialAction(input: {
  phone: string;
  email: string;
  password: string;
}): Promise<LinkResult> {
  const phone = normalizePhone(input.phone);
  const email = input.email.trim();

  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: '휴대폰 번호 형식이 올바르지 않습니다.' };
  }
  if (!EMAIL_REGEX.test(email)) {
    return { ok: false, error: '이메일 형식이 올바르지 않습니다.' };
  }
  if (!input.password || input.password.length < 8) {
    return { ok: false, error: '비밀번호는 8자 이상이어야 합니다.' };
  }
  if (!(await isPhoneVerified(phone))) {
    return { ok: false, error: '휴대폰 인증을 먼저 완료해주세요.' };
  }

  const owner = await prisma.profile.findFirst({
    where: { phone, deletedAt: null },
    select: { id: true },
  });
  if (!owner) {
    return { ok: false, error: '해당 번호로 가입된 계정을 찾을 수 없습니다.' };
  }
  // 이미 비밀번호가 있으면 통합 대상 아님 (로그인/비밀번호 재설정 안내).
  if (await hasPasswordLogin(owner.id)) {
    return {
      ok: false,
      error:
        '이미 이메일로 로그인할 수 있는 계정입니다. 로그인 또는 비밀번호 재설정을 이용해주세요.',
    };
  }

  // 이메일 중복 검사 — 대상 계정 자신은 제외(자기 카카오 이메일 유지 허용).
  const emailOwner = await prisma.profile.findFirst({
    where: { email: { equals: email, mode: 'insensitive' }, NOT: { id: owner.id } },
    select: { id: true },
  });
  if (emailOwner) {
    return { ok: false, error: '이미 사용 중인 이메일입니다.' };
  }

  const admin = createSupabaseSecretClient();
  const { error } = await admin.auth.admin.updateUserById(owner.id, {
    email,
    password: input.password,
    email_confirm: true,
  });
  if (error) {
    console.error('[account-link] updateUserById(email+password) failed', { userId: owner.id });
    return { ok: false, error: '계정 통합에 실패했습니다. 이미 사용 중인 이메일일 수 있어요.' };
  }
  // profiles.email은 auth email-change 트리거가 동기화하지만, 트리거 부재 환경
  // 대비 명시적으로도 맞춘다 (같은 값이라 멱등).
  await prisma.profile.update({ where: { id: owner.id }, data: { email } });

  await clearPhoneVerifications(phone).catch(() => undefined);

  // 통합 직후 바로 로그인시켜 사용자가 다시 입력하지 않게 한다.
  const supabase = await createSupabaseServerClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password: input.password,
  });
  if (signInError) {
    console.error('[account-link] auto sign-in failed', { userId: owner.id });
  }

  return { ok: true };
}
