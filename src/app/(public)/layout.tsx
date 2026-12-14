import type { ReactNode } from 'react';

import { BfcacheReload } from '@/components/BfcacheReload';
import { PublicShell } from '@/components/PublicShell';
import { ReturnReminderModal } from '@/components/ReturnReminderModal';
import { TermsConsentModal } from '@/components/TermsConsentModal';
import { getCurrentProfile, toSessionProfile } from '@/lib/auth';
import { RETURN_REMINDER_DAYS } from '@/lib/domain';
import { needsTermsConsent } from '@/lib/legal/terms';
import { getReturnReminders } from '@/lib/queries/me';
import { getFaqGuideEnabled } from '@/lib/queries/site-settings';

export default async function PublicGroupLayout({ children }: { children: ReactNode }) {
  const [profile, faqGuideEnabled] = await Promise.all([getCurrentProfile(), getFaqGuideEnabled()]);

  // 로그인한 인플루언서에게만 마감 임박 후기 제출 리마인더 모달을 띄운다
  // (세션당 1회). 임박(마감 N일 전 이내) 건을 골라 넘기는데, **마감이 지난 건도
  // 포함한다** — daysLeft가 음수면 이 조건에 자연히 걸린다. 제출 폼이 계속
  // 열려 있으므로 오히려 가장 재촉해야 할 건이다(2026-08-24 결정).
  const imminentReminders =
    profile?.role === 'influencer'
      ? (await getReturnReminders(profile.id)).filter((r) => r.daysLeft <= RETURN_REMINDER_DAYS)
      : [];

  // 약관 동의가 없는 기존 회원은 다른 무엇보다 먼저 동의를 받는다. 레이아웃에
  // 두는 이유는 특정 페이지가 아니라 "로그인한 채 서비스를 쓰는 모든 순간"이
  // 대상이기 때문이다. profile은 이미 위에서 읽었으므로 추가 쿼리가 없다.
  const showTermsConsent = !!profile && needsTermsConsent(profile);

  return (
    <PublicShell profile={toSessionProfile(profile)} faqGuideEnabled={faqGuideEnabled}>
      <BfcacheReload />
      {children}
      {showTermsConsent && <TermsConsentModal />}
      <ReturnReminderModal reminders={imminentReminders} />
    </PublicShell>
  );
}
