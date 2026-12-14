'use server';

import { revalidatePath } from 'next/cache';

import { requireProfile } from '@/lib/auth';
import { hasAllRequiredConsents } from '@/lib/legal/consent';
import { prisma } from '@/lib/prisma';

export type TermsConsentResult = { ok: true } | { ok: false; error: string };

// 기가입 회원의 약관 동의를 기록한다. 약관 동의 UI가 없던 시절에 가입했거나
// (카카오 가입 경로), 약관이 개정돼 재동의가 필요한 회원이 로그인 시 뜨는
// 모달에서 호출한다.
//
// 신규 가입은 이 액션을 쓰지 않는다 — 가입 절차 안에서(signupAction /
// completeOnboardingAction) 동의를 받고 같은 컬럼을 채운다.
export async function agreeToTermsAction(formData: FormData): Promise<TermsConsentResult> {
  const profile = await requireProfile();

  // 화면의 버튼 비활성화는 방어선이 아니다. 가입 경로들과 같은 검사를 한다.
  if (!hasAllRequiredConsents(formData)) {
    return { ok: false, error: '필수 항목에 모두 동의해주세요.' };
  }

  await prisma.profile.update({
    where: { id: profile.id },
    data: { termsAgreedAt: new Date() },
  });

  // 레이아웃이 profile을 읽어 모달 노출을 결정하므로 갱신해야 모달이 닫힌다.
  revalidatePath('/', 'layout');
  return { ok: true };
}
