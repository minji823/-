'use server';

import { hasPasswordLogin, KAKAO_ONLY_PASSWORD_MESSAGE } from '@/lib/auth/account-kind';
import { clearPhoneVerifications, isPhoneVerified } from '@/lib/auth/phone-verification';
import { isSyntheticEmail } from '@/lib/email';
import { isValidKoreanMobile, normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

// 이메일 로컬파트를 부분 마스킹. ab***@gmail.com 형태. 너무 짧으면 첫 글자만.
function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

export type FindIdResult =
  | {
      ok: true;
      // 사용 가능한 로그인 수단. 이메일 로그인이 가능하면 maskedEmail 제공.
      hasEmail: boolean;
      hasKakao: boolean;
      maskedEmail: string | null;
    }
  | { ok: false; error: string };

// 아이디(가입 이메일) 찾기. 전화번호 OTP 인증을 먼저 통과해야 한다(account 모드).
// 인증된 번호로 가입된 계정의 이메일(마스킹) + 로그인 수단(이메일/카카오/둘 다)을
// 돌려준다.
export async function findEmailByPhoneAction(rawPhone: string): Promise<FindIdResult> {
  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: '휴대폰 번호 형식이 올바르지 않습니다.' };
  }
  // 본인인증 확인 — 최근 verified OTP row가 있어야 한다.
  if (!(await isPhoneVerified(phone))) {
    return { ok: false, error: '휴대폰 인증을 먼저 완료해주세요.' };
  }

  const profile = await prisma.profile.findFirst({
    where: { phone, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!profile) {
    return { ok: false, error: '해당 번호로 가입된 계정을 찾을 수 없습니다.' };
  }

  // 이메일 로그인 가능 여부는 비밀번호 유무로 본다 — 카카오가 실제 이메일을 준 카카오 전용
  // 계정은 주소가 진짜여도 그걸로 로그인할 수 없다(예전엔 이메일 모양만 봐서 「이메일 로그인」
  // 으로 안내했다). 카카오 연결 여부는 auth identities로 확인.
  const hasEmail = !isSyntheticEmail(profile.email) && (await hasPasswordLogin(profile.id));
  let hasKakao = false;
  try {
    const admin = createSupabaseSecretClient();
    const { data } = await admin.auth.admin.getUserById(profile.id);
    hasKakao = (data.user?.identities ?? []).some((i) => i.provider === 'kakao');
  } catch (e) {
    console.error('[find-id] getUserById failed', { userId: profile.id, error: e });
  }

  return {
    ok: true,
    hasEmail,
    hasKakao,
    maskedEmail: hasEmail ? maskEmail(profile.email) : null,
  };
}

export type ResetPasswordResult = { ok: true } | { ok: false; error: string };

// 비밀번호 재설정. 전화번호 OTP 인증 통과 후 새 비밀번호를 설정한다. 서비스
// 롤 클라이언트로 auth 유저의 비밀번호를 직접 갱신한다(이메일 복구 링크 대신
// 알림톡 본인인증 기반). 카카오 전용 계정(비밀번호 없음)은 비밀번호 로그인
// 수단이 없으므로 여기서 만들지 않고 카카오 로그인/계정 통합으로 안내한다.
export async function resetPasswordByPhoneAction(input: {
  phone: string;
  email: string;
  newPassword: string;
}): Promise<ResetPasswordResult> {
  const phone = normalizePhone(input.phone);
  const email = input.email.trim();
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: '휴대폰 번호 형식이 올바르지 않습니다.' };
  }
  if (!email) {
    return { ok: false, error: '가입한 이메일(아이디)을 입력해주세요.' };
  }
  if (!input.newPassword || input.newPassword.length < 8) {
    return { ok: false, error: '비밀번호는 8자 이상이어야 합니다.' };
  }
  if (!(await isPhoneVerified(phone))) {
    return { ok: false, error: '휴대폰 인증을 먼저 완료해주세요.' };
  }

  const profile = await prisma.profile.findFirst({
    where: { phone, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!profile) {
    return { ok: false, error: '해당 번호로 가입된 계정을 찾을 수 없습니다.' };
  }
  // 비밀번호가 없는 카카오 전용 계정은 여기서 만들지 않는다(2026-12-02). 예전에는 가짜
  // 이메일 계정만 막아, 카카오가 실제 이메일을 준 카카오 전용 계정은 재설정으로 비밀번호가
  // 생겼다 — 계정 통합(로그인 이메일 지정)을 건너뛰는 경로다. 이메일 모양이 아니라 비밀번호
  // 유무로 본다.
  if (!(await hasPasswordLogin(profile.id))) {
    return { ok: false, error: KAKAO_ONLY_PASSWORD_MESSAGE };
  }
  // 입력한 이메일이 인증한 번호의 계정과 일치해야 한다 — 정확한 계정 지정 +
  // 비밀번호 저장 시 브라우저가 올바른 아이디로 기록하도록.
  if (profile.email.toLowerCase() !== email.toLowerCase()) {
    return { ok: false, error: '입력한 이메일이 인증한 번호의 계정과 일치하지 않습니다.' };
  }

  const supabase = createSupabaseSecretClient();
  const { error } = await supabase.auth.admin.updateUserById(profile.id, {
    password: input.newPassword,
  });
  if (error) {
    console.error('[reset-password] updateUserById failed', { userId: profile.id });
    return { ok: false, error: '비밀번호 재설정에 실패했습니다. 잠시 후 다시 시도해주세요.' };
  }

  // 사용한 OTP 이력 정리 — 재사용 방지.
  await clearPhoneVerifications(phone).catch(() => undefined);
  return { ok: true };
}
