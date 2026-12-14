'use server';

import { getTranslations } from 'next-intl/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { clearPhoneVerifications, isPhoneVerified } from '@/lib/auth/phone-verification';
import { isRejoinBlocked } from '@/lib/auth/rejoin';
import { hasAllRequiredConsents } from '@/lib/legal/consent';
import { normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Field-level error keys mirror the client form's FieldErrors type so the
// UI can highlight individual inputs without resetting other values.
export type SignupFieldErrors = Partial<
  Record<'name' | 'email' | 'password' | 'phone' | 'agree', string>
>;

export type SignupResult =
  | { ok: true; needsEmailConfirmation: false }
  | { ok: true; needsEmailConfirmation: true; email: string }
  | { ok: false; error?: string; errors?: SignupFieldErrors };

// 가입 폼이 디바운스해서 호출. 이메일 입력 도중 즉시 "이미 가입된 이메일"
// 피드백을 위해. 형식이 분명히 잘못된 입력은 굳이 DB 안 찔러도 되도록
// 호출자가 미리 게이팅하길 권장.
//
// 가입 가능 여부의 권위는 `auth.users`다 — 실제 가입은 supabase.auth.signUp이
// 거기를 보고 "already registered"를 던진다. 반면 `public.profiles`는 그
// 하위 동기화 테이블이라 둘이 어긋날 수 있다 (예: `prisma migrate reset`은
// public만 비우고 Supabase auth 스키마는 남긴다 → auth.users엔 있는데
// profiles엔 없는 이메일이 "사용 가능"으로 통과한 뒤 제출에서 거절). 시드가
// profiles에 직접 넣은 계정은 그 반대다. 그래서 두 곳을 모두 확인해, 클라이언트
// 검사가 서버 거절을 항상 선반영하도록 한다. Prisma는 postgres 슈퍼유저로
// 접속하므로 auth 스키마를 raw 쿼리로 읽을 수 있다.
export async function checkEmailDuplicateAction(email: string): Promise<boolean> {
  const normalized = email.trim();
  if (!normalized) return false;

  const [profileMatch, authRows] = await Promise.all([
    prisma.profile.findFirst({
      where: { email: { equals: normalized, mode: 'insensitive' } },
      select: { id: true },
    }),
    prisma.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM auth.users WHERE lower(email) = lower(${normalized})
      ) AS "exists"
    `,
  ]);

  return !!profileMatch || (authRows[0]?.exists ?? false);
}

// 입점사 가입 흐름이 비활성 단계라 공개 셀프 가입은 인플루언서 단일 타입만 허용.
// 입점사 계정은 admin이 /admin/brands에서 직접 생성하는 경로만 사용.
const ALLOWED_ROLE = 'influencer' as const;

export async function signupAction(formData: FormData): Promise<SignupResult> {
  const t = await getTranslations();
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  const phone = String(formData.get('phone') ?? '').trim();
  const role = String(formData.get('role') ?? '');

  const errors: SignupFieldErrors = {};
  if (!name) errors.name = t('signup.errorNameRequired');
  if (!email) errors.email = t('signup.errorEmailRequired');
  if (!phone) errors.phone = t('signup.errorPhoneRequired');
  if (!password) errors.password = t('signup.errorPasswordRequired');
  else if (password.length < 8) errors.password = t('signup.errorPasswordTooShort');
  if (!hasAllRequiredConsents(formData)) errors.agree = t('signup.errorAgreeRequired');
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  // 서버 측 휴대폰 인증 확인. 클라이언트 disabled 우회를 막기 위해 항상 검증.
  // PhoneVerification 테이블에 최근 5분 내 verified row가 있어야 통과.
  const phoneOk = await isPhoneVerified(phone);
  if (!phoneOk) {
    return { ok: false, errors: { phone: t('signup.errorPhoneNotVerified') } };
  }

  // 인증 요청 시점에 이미 한 번 검사하지만, 그 사이 다른 사용자가 같은 번호로
  // 가입을 완료했을 가능성 (race condition) + API 직접 호출 우회 차단을 위한
  // 최종 확인. 정규화한 값으로 비교 → DB에도 정규화한 값을 저장.
  const normalizedPhone = normalizePhone(phone);
  const phoneExists = await prisma.profile.findFirst({
    where: { phone: normalizedPhone },
    select: { id: true },
  });
  if (phoneExists) {
    return { ok: false, errors: { phone: t('signup.errorPhoneInUse') } };
  }

  // 최근 탈퇴 번호 24시간 재가입 제한. OTP 요청 단계에서 이미 막지만, API 직접
  // 호출 우회를 대비한 최종 방어선 (예외 목록은 통과).
  if (await isRejoinBlocked(normalizedPhone)) {
    return { ok: false, errors: { phone: t('phone.errorRejoinBlocked') } };
  }

  if (role !== ALLOWED_ROLE) {
    // 폼이 hidden input으로 'influencer'를 넣는데, 손으로 변조한 요청은 거절.
    return { ok: false, error: t('signup.errorInfluencerOnly') };
  }

  const supabase = await createSupabaseServerClient();
  // Only `name` goes into metadata. The handle_new_auth_user trigger creates
  // the profile as an un-onboarded influencer with no phone and ignores any
  // role/phone/onboarded in metadata — this endpoint is callable directly with
  // the public key, so those values can't be trusted there. The verified phone
  // and onboarded flag are written below through Prisma instead.
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } },
  });

  if (error) {
    if (error.message.toLowerCase().includes('already registered')) {
      return { ok: false, errors: { email: t('signup.emailDuplicate') } };
    }
    return { ok: false, error: t('signup.errorSignupFailed') };
  }

  // 가입 성공 — 같은 번호의 OTP 이력을 정리해서 추후 재발급 throttle에 걸리지
  // 않도록. 실패해도 가입 자체엔 영향 없음.
  await clearPhoneVerifications(phone).catch(() => undefined);

  // 가입 폼에서 검증을 마친 값을 profile에 쓴다. profile은 auth.users INSERT
  // 트리거가 같은 트랜잭션에서 만들어 두므로 바로 갱신할 수 있다.
  //   - phone: 위에서 OTP 인증·중복·재가입 제한을 통과한 정규화 번호.
  //   - onboarded: 이 폼이 온보딩을 겸한다(역할은 트리거 기본값 influencer).
  //   - termsAgreedAt: 이걸 채워야 기존 회원용 동의 모달(TermsConsentModal)이
  //     방금 가입한 사람에게 다시 뜨지 않는다.
  // 실패해도 가입을 되돌리지는 않는다 — onboarded가 false로 남으면 로그인 후
  // /onboarding으로 안내돼 가입을 마무리하게 된다.
  if (data.user) {
    const userId = data.user.id;
    await prisma.profile
      .update({
        where: { id: userId },
        data: { phone: normalizedPhone, onboarded: true, termsAgreedAt: new Date() },
      })
      .catch((e) => {
        // 에러 객체는 싣지 않는다 — Prisma 검증 에러가 인자를 그대로 직렬화한다.
        console.error('[signup] profile 갱신 실패', {
          userId,
          kind: e instanceof Error ? e.name : 'unknown',
        });
      });
  }

  // Supabase returns a session only when email confirmation is OFF.
  // When confirmation is ON, the auth.users row exists but no session yet.
  if (!data.session) {
    return { ok: true, needsEmailConfirmation: true, email };
  }

  revalidatePath('/', 'layout');
  redirect('/');
}
