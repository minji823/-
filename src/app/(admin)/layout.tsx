import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { AdminShell } from '@/components/AdminShell';
import { getCurrentProfile, toSessionProfile } from '@/lib/auth';
import { getAdminNotifications } from '@/lib/queries/admin-notifications';
import { SITE_NAME } from '@/lib/seo/metadata';

// The admin area must never surface in search. This is the meta-tag layer of a
// three-part block; the HTTP `X-Robots-Tag` header on /admin/* (next.config.ts)
// is the one that actually guarantees it, since it applies to redirect and
// non-HTML responses too, and robots.txt keeps crawl budget off the path.
//
// Declaring a title/description here also stops all 26 admin pages from
// inheriting the public site's keyword description from the root layout.
export const metadata: Metadata = {
  // `absolute`, not `default`: a child segment's `default` is still run through
  // an ancestor's template, so the root's '%s | 캠페인 허브' turned this into
  // "캠페인 허브 Admin | 캠페인 허브". `absolute` opts this segment out while the
  // sibling `template` still applies to any admin page that sets its own title.
  title: { absolute: `${SITE_NAME} Admin`, template: `%s | ${SITE_NAME} Admin` },
  description: '운영자 전용 관리 화면입니다.',
  robots: { index: false, follow: false, nocache: true },
};

export default async function AdminGroupLayout({ children }: { children: ReactNode }) {
  const profile = await getCurrentProfile();
  // 헤더 알림은 운영자 전용이다. 로그인 화면·입점사 계정에서는 조회 자체를 하지
  // 않는다 — 남의 지원자 이름이 헤더에 스쳐 지나가는 일이 없어야 한다.
  const notifications = profile?.role === 'admin' ? await getAdminNotifications() : null;

  return (
    <AdminShell profile={toSessionProfile(profile)} notifications={notifications}>
      {children}
    </AdminShell>
  );
}
