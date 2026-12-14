import { Plus } from 'lucide-react';
import Link from 'next/link';

import { AdminCampaignsView } from '@/components/AdminCampaignsView';
import { Button } from '@/components/ui/button';
import {
  DEFAULT_PAGE_SIZE,
  firstParam,
  kstToday,
  parsePageSize,
  readEnumParam,
  readPageParam,
  readSortParam,
} from '@/lib/admin-list-params';
import { requireAdmin } from '@/lib/auth';
import { CAMPAIGN_STATUSES, CAMPAIGN_TYPES, CITIES, THEMES } from '@/lib/domain';
import {
  getAdminCampaigns,
  type AdminCampaignFilters,
  type CampaignSort,
} from '@/lib/queries/admin-campaigns';

const SORTS: readonly CampaignSort[] = ['default', 'deadline_asc', 'deadline_desc'];

type SearchParams = Record<string, string | string[] | undefined>;

// The URL is the single source of truth for this list; everything is parsed
// through the shared allow-list helpers so a hand-edited param degrades to the
// default instead of erroring.
function parseFilters(sp: SearchParams): AdminCampaignFilters {
  const enumOrUndefined = <T extends string>(raw: SearchParams[string], allowed: readonly T[]) => {
    const value = readEnumParam(raw, allowed);
    return value === 'all' ? undefined : value;
  };
  return {
    q: firstParam(sp.q)?.trim() || undefined,
    campaignType: enumOrUndefined(sp.type, CAMPAIGN_TYPES),
    city: enumOrUndefined(sp.city, CITIES),
    theme: enumOrUndefined(sp.theme, THEMES),
    status: enumOrUndefined(sp.status, CAMPAIGN_STATUSES),
    alwaysOpenOnly: firstParam(sp.alwaysOpen) === '1',
    expiredOnly: firstParam(sp.expired) === '1',
    sort: readSortParam(sp.sort, SORTS, 'default'),
  };
}

export default async function AdminCampaignsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const filters = parseFilters(sp);
  const result = await getAdminCampaigns(filters, {
    page: readPageParam(sp.page),
    pageSize: parsePageSize(sp.size) ?? DEFAULT_PAGE_SIZE,
  });

  return (
    // 페이지 헤더는 디자인 기준 폭(container), 표는 AdminCampaignsView 안에서
    // ListTableArea로 뷰포트 폭을 쓴다.
    <div className="space-y-8 py-8">
      <div className="container mx-auto flex items-center justify-between px-4">
        <div>
          <h2 className="mb-2">캠페인 목록</h2>
          <p className="text-muted-foreground text-sm">
            체험단·기자단·이벤트를 통합해 한 화면에서 관리합니다.
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/campaigns/new">
            <Plus className="mr-2 h-4 w-4" />새 캠페인 만들기
          </Link>
        </Button>
      </div>

      {/* 파생 마감(신청 종료일 경과) 판정의 기준일. 클라이언트에서 new Date()로
          잡으면 자정 경계에서 SSR과 어긋난다. */}
      <AdminCampaignsView result={result} filters={filters} today={kstToday()} />
    </div>
  );
}
