'use server';

import { revalidatePath } from 'next/cache';
import { redirect, RedirectType } from 'next/navigation';

import { getCurrentAuthUser, requireProfile } from '@/lib/auth';
import { findPendingMergeTarget } from '@/lib/auth/pending-merge';
import { safeRedirectPath } from '@/lib/http/safe-redirect';
import { hasAllRequiredConsents } from '@/lib/legal/consent';
import { prisma } from '@/lib/prisma';

export type OnboardingResult = { ok: true } | { ok: false; error: string };

// 입점사 기능이 비활성 단계라 OAuth 첫 진입자는 인플루언서로만 등록.
// 입점사 계정은 admin이 /admin/brands에서 직접 생성하는 경로만 사용.
const FORCED_ROLE = 'influencer' as const;

export async function completeOnboardingAction(formData: FormData): Promise<OnboardingResult> {
  const profile = await requireProfile();

  // 통합 결정이 걸려 있으면 온보딩을 끝낼 수 없다. 화면에서 새 계정 선택지를
  // 없앴지만 그건 UI일 뿐이고, 이 액션을 직접 호출하면 같은 번호로 두 번째
  // 계정이 굳는다 — 매너 온도·24시간 재가입 제한 우회로가 된다.
  const authUser = await getCurrentAuthUser();
  if (await findPendingMergeTarget(authUser, profile.id)) {
    return { ok: false, error: '이미 가입된 계정이 있어 통합 여부를 먼저 선택해야 합니다.' };
  }

  // Admins are minted manually in the DB and authenticate on the admin
  // host. Defensive bounce — shouldn't be reachable in normal flow.
  if (profile.role === 'admin') {
    redirect('/');
  }

  const name = String(formData.get('name') ?? '').trim();
  if (!name) return { ok: false, error: '이름을 입력해주세요.' };

  // 카카오 가입의 약관 동의는 여기서 받는다. 이메일 가입(signupAction)과 같은
  // 검사다 — 화면의 제출 버튼 비활성화는 방어선이 아니고, 이 단계를 통과해야
  // 비로소 계정이 완성되므로(onboarded=true) 동의 없이 회원이 될 수 없다.
  if (!hasAllRequiredConsents(formData)) {
    return { ok: false, error: '필수 항목에 모두 동의해주세요.' };
  }

  const next = safeRedirectPath(String(formData.get('next') ?? ''), '/');

  await prisma.profile.update({
    where: { id: profile.id },
    // 동의 시점을 남긴다 — 이걸 채워야 기존 회원용 동의 모달(TermsConsentModal)이
    // 방금 가입한 사람에게 다시 뜨지 않는다.
    data: { name, role: FORCED_ROLE, onboarded: true, termsAgreedAt: new Date() },
  });

  revalidatePath('/', 'layout');
  // Return to the page the signup flow was headed to; replace so onboarding
  // doesn't linger in history.
  redirect(next, RedirectType.replace);
}
