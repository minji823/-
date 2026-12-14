import { getLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';

import { MeTabs } from '@/components/MeTabs';
import { MyApplicationsView } from '@/components/MyApplicationsView';
import { requireOnboarded } from '@/lib/auth';
import {
  APPLICATION_STATUSES,
  CAMPAIGN_TYPES,
  MY_APPLICATION_BUCKETS,
  type MyApplicationBucket,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { getMyApplications, getReturnReminders } from '@/lib/queries/me';

// 알 수 없는 ?tab= 값은 기본 탭으로 떨어뜨린다.
function readTab(raw: string | string[] | undefined): MyApplicationBucket {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (MY_APPLICATION_BUCKETS as readonly string[]).includes(value ?? '')
    ? (value as MyApplicationBucket)
    : 'applied';
}

// ?type= / ?status= 도 같은 방식으로 허용목록을 통과한 값만 받는다. 필터는 클라이언트에서
// 걸리지만(서버 쿼리는 그대로), 상세에 들어갔다 뒤로가기해도 필터가 복원되도록
// 초기값을 URL에서 읽어 내린다.
function readEnum<T extends string>(
  raw: string | string[] | undefined,
  allowed: readonly T[],
): T | 'all' {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (allowed as readonly string[]).includes(value ?? '') ? (value as T) : 'all';
}

export default async function MyPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string | string[];
    type?: string | string[];
    status?: string | string[];
  }>;
}) {
  const profile = await requireOnboarded();

  // /me is the influencer side. Brands have their own dashboard;
  // admins authenticate on the admin host and shouldn't land here.
  if (profile.role === 'admin') redirect('/');
  if (profile.role === 'brand') redirect('/brand');

  const locale = (await getLocale()) as Locale;
  const { tab, type, status } = await searchParams;
  const [applications, reminders] = await Promise.all([
    getMyApplications(profile.id, locale),
    getReturnReminders(profile.id),
  ]);
  // 마감이 지난 건도 센다 — 폼이 열려 있어 여전히 제출해야 할 일이다.
  const returnDueCount = reminders.length;

  return (
    <>
      <MeTabs returnDueCount={returnDueCount} />
      <MyApplicationsView
        profileName={profile.name}
        profilePhone={profile.phone ?? ''}
        applications={applications}
        initialTab={readTab(tab)}
        initialType={readEnum(type, CAMPAIGN_TYPES)}
        initialStatus={readEnum(status, APPLICATION_STATUSES)}
      />
    </>
  );
}
