import { redirect } from 'next/navigation';

import { OnboardingForm } from '@/components/OnboardingForm';
import { getCurrentAuthUser, requireProfile } from '@/lib/auth';
import { findPendingMergeTarget } from '@/lib/auth/pending-merge';
import { safeRedirectPath } from '@/lib/http/safe-redirect';

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; blocked?: string }>;
}) {
  const profile = await requireProfile();
  const query = await searchParams;
  // Destination to return to after onboarding (carried from the login flow).
  const next = safeRedirectPath(query.next, '');
  // 회원 전용 화면·동작에서 가드에 막혀 넘어왔다는 표식(redirectToOnboarding).
  // 그냥 들른 경우와 구분해 "왜 여기로 왔는지"를 화면에 적어준다.
  const blocked = query.blocked === '1';

  if (profile.onboarded) {
    // Already done — honor the intended page, else the role's home.
    // Admin shouldn't reach onboarding (no OAuth signup path), but be defensive.
    redirect(next || (profile.role === 'brand' ? '/brand' : '/'));
  }

  // 카카오 가입 번호가 기존 일반 계정과 겹쳐 콜백이 app_metadata에 남긴 통합 대상.
  // 대상 계정이 실제로 존재하면 이름 입력 대신 통합 결정만 노출한다(새 계정
  // 선택지 없음). 같은 판정을 completeOnboardingAction도 다시 수행한다.
  const authUser = await getCurrentAuthUser();
  const showMerge = !!(await findPendingMergeTarget(authUser, profile.id));

  return (
    <div className="container mx-auto max-w-md px-4 py-12">
      <OnboardingForm
        defaultName={profile.name}
        next={next}
        showMerge={showMerge}
        blocked={blocked}
      />
    </div>
  );
}
