import { notFound, redirect } from 'next/navigation';

import { MeTabs } from '@/components/MeTabs';
import { ProfileEditView } from '@/components/ProfileEditView';
import { requireOnboarded } from '@/lib/auth';
import { hasPasswordLogin } from '@/lib/auth/account-kind';
import { safeRedirectPath } from '@/lib/http/safe-redirect';
import { getMyProfileInfo, getReturnReminders } from '@/lib/queries/me';
import { getMySocialConnections } from '@/lib/queries/social-connections';
import { isSocialOAuthEnabled } from '@/lib/social/oauth';

export default async function MyProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const profile = await requireOnboarded();
  // 신청 폼의 「내 정보에서 수정하기」로 왔으면 돌아갈 캠페인 경로. 캠페인 상세만
  // 받는다 — 화면이 "신청으로 돌아가기"라고 말하므로 다른 곳으로 보내면 거짓말이 된다.
  const returnTo = safeRedirectPath((await searchParams).returnTo, '');
  const applyReturnTo = returnTo.startsWith('/campaigns/') ? returnTo : undefined;

  // 인플루언서 전용 영역 (캠페인 현황 탭과 동일 가드).
  if (profile.role === 'admin') redirect('/');
  if (profile.role === 'brand') redirect('/brand');

  const info = await getMyProfileInfo(profile.id);
  if (!info) notFound();

  // 연결 흐름이 켜졌을 때만 기존 연결을 조회(데모 비활성 시 빈 배열).
  const oauthEnabled = isSocialOAuthEnabled();
  const [connections, reminders, hasPassword] = await Promise.all([
    oauthEnabled ? getMySocialConnections(profile.id) : Promise.resolve([]),
    getReturnReminders(profile.id),
    // 계정 카드의 「비밀번호 변경」/「계정 통합」 갈림. 카카오가 실제 이메일을 준 카카오
    // 전용 계정도 있어 이메일 모양(isSyntheticEmail)이 아니라 비밀번호 유무로 본다.
    hasPasswordLogin(profile.id),
  ]);
  // 마감이 지난 건도 센다 — 폼이 열려 있어 여전히 제출해야 할 일이다.
  const returnDueCount = reminders.length;

  return (
    <>
      <MeTabs returnDueCount={returnDueCount} />
      <ProfileEditView
        info={info}
        oauthEnabled={oauthEnabled}
        connections={connections}
        applyReturnTo={applyReturnTo}
        hasPassword={hasPassword}
      />
    </>
  );
}
