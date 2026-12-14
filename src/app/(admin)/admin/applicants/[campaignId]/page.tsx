import { notFound } from 'next/navigation';

import { ApplicantsView } from '@/components/ApplicantsView';
import { firstParam, kstToday, readSortParam } from '@/lib/admin-list-params';
import { requireAdmin } from '@/lib/auth';
import { getCampaignWithApplicants } from '@/lib/queries/applicants';
import { APPLICATION_SORTS, DEFAULT_APPLICATION_SORT } from '@/lib/queries/application-sort';

// 이 화면으로 오는 입구가 캠페인 목록·전체 지원내역·1:1 문의 상세 세 곳이라,
// 어디서 왔는지를 ?from= 으로 받아 돌아갈 곳을 정한다. 값은 화이트리스트로만
// 해석해 열린 리다이렉트가 되지 않게 한다.
const BACK_TARGETS = {
  campaigns: { href: '/admin/campaigns', label: '캠페인 목록으로 돌아가기' },
  applications: { href: '/admin/applications', label: '전체 지원내역으로 돌아가기' },
  inquiries: { href: '/admin/inquiries', label: '문의 목록으로 돌아가기' },
} as const;

type BackKey = keyof typeof BACK_TARGETS;

function backTarget(from: string | undefined): (typeof BACK_TARGETS)[BackKey] {
  return from && from in BACK_TARGETS ? BACK_TARGETS[from as BackKey] : BACK_TARGETS.campaigns;
}

export default async function ApplicantsPage({
  params,
  searchParams,
}: {
  params: Promise<{ campaignId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdmin();
  const { campaignId } = await params;
  const sp = await searchParams;
  // 정렬은 전체 지원내역과 같은 규약(?sort=)을 쓴다 — 두 화면 사이를 오갈 때
  // 같은 파라미터가 같은 뜻이어야 한다.
  const sort = readSortParam(sp.sort, APPLICATION_SORTS, DEFAULT_APPLICATION_SORT);
  const data = await getCampaignWithApplicants(campaignId, 'admin', sort);
  if (!data) notFound();

  const back = data.deleted
    ? { href: '/admin/campaigns/deleted', label: '삭제된 캠페인으로 돌아가기' }
    : backTarget(firstParam(sp.from) ?? undefined);

  return (
    <ApplicantsView
      campaign={data.campaign}
      views={data.views}
      viewerRole="admin"
      readOnly={data.deleted}
      backHref={back.href}
      backLabel={back.label}
      sort={sort}
      // D-day 기준일은 서버에서 KST로 계산해 내린다 — 클라이언트에서 잡으면
      // 자정 경계에서 SSR 결과와 어긋난다.
      today={kstToday()}
    />
  );
}
