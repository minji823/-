import { AdminApplicationsView } from '@/components/AdminApplicationsView';
import { DETAIL_TABS, type DetailTab } from '@/components/ApplicantDetailDialog';
import {
  DEFAULT_PAGE_SIZE,
  firstParam,
  kstToday,
  parsePageSize,
  readDateParam,
  readEnumParam,
  readPageParam,
  readSortParam,
  readUuidParam,
} from '@/lib/admin-list-params';
import { requireAdmin } from '@/lib/auth';
import { APPLICATION_STATUSES, CAMPAIGN_TYPES, CITIES, THEMES } from '@/lib/domain';
import {
  getAdminApplications,
  getCampaignFilterOptions,
  type AdminApplicationFilters,
} from '@/lib/queries/admin-applications';
import { APPLICATION_SORTS, DEFAULT_APPLICATION_SORT } from '@/lib/queries/application-sort';

type SearchParams = Record<string, string | string[] | undefined>;

// The URL is the single source of truth for this list. Every param goes through
// an allow-list so a hand-edited value degrades to the default rather than
// erroring — including ?campaign=, where an unknown id simply yields no rows.
function parseFilters(sp: SearchParams): AdminApplicationFilters {
  const enumOrUndefined = <T extends string>(raw: SearchParams[string], allowed: readonly T[]) => {
    const value = readEnumParam(raw, allowed);
    return value === 'all' ? undefined : value;
  };
  return {
    q: firstParam(sp.q)?.trim() || undefined,
    campaignId: readUuidParam(sp.campaign),
    status: enumOrUndefined(sp.status, APPLICATION_STATUSES),
    campaignType: enumOrUndefined(sp.type, CAMPAIGN_TYPES),
    city: enumOrUndefined(sp.city, CITIES),
    theme: enumOrUndefined(sp.theme, THEMES),
    // 기본값은 이용일 — 운영에서 기간을 걸어 보는 건 대부분 "언제 이용하는 건인가"다.
    // 기본값이므로 URL에는 'applied'일 때만 실린다.
    dateField: firstParam(sp.dateField) === 'applied' ? 'applied' : 'visit',
    from: readDateParam(sp.from),
    to: readDateParam(sp.to),
    // 상태 탭과 독립인 토글이라 별도 파라미터로 둔다.
    changeRequest: firstParam(sp.change) === 'pending' ? 'pending' : undefined,
    confirmedCancel: firstParam(sp.cancel) === 'post_confirm' ? 'post_confirm' : undefined,
    returnOverdue: firstParam(sp.overdue) === '1',
    confirmationReview: firstParam(sp.confirm) === 'review' ? 'pending' : undefined,
    returnReview: firstParam(sp.review) === '1',
    upcomingOnly: firstParam(sp.upcoming) === '1',
    sort: readSortParam(sp.sort, APPLICATION_SORTS, DEFAULT_APPLICATION_SORT),
  };
}

// 상세 모달을 어느 탭으로 열지. 알림 종류마다 봐야 할 곳이 다르다 — 일정 변경은
// 일정 탭, 확정 이후 취소는 「신청 정보」(끝난 건에서 「취소 철회」가 있는 탭)다.
function detailTabParam(raw: SearchParams[string]): DetailTab {
  const value = readEnumParam(raw, DETAIL_TABS);
  return value === 'all' ? 'return' : value;
}

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const filters = parseFilters(sp);

  const [result, campaignOptions] = await Promise.all([
    getAdminApplications(filters, {
      page: readPageParam(sp.page),
      pageSize: parsePageSize(sp.size) ?? DEFAULT_PAGE_SIZE,
    }),
    getCampaignFilterOptions(),
  ]);

  return (
    <AdminApplicationsView
      result={result}
      filters={filters}
      campaignOptions={campaignOptions}
      // D-day 기준일은 서버에서 KST로 계산해 내린다 — 클라이언트에서 잡으면
      // 자정 경계에서 SSR 결과와 어긋난다.
      today={kstToday()}
      // 헤더 🔔에서 넘어온 건. 필터가 아니라 **화면 동작**이라 parseFilters가 아니라
      // 여기서 따로 읽는다 — 쿼리 조건에 섞이면 목록이 그 한 건으로 좁혀진다.
      openApplicationId={readUuidParam(sp.application)}
      // 어느 탭으로 열지. 기본값이 'return'인 것은 이 딥링크가 리턴 검수 알림(지금은
      // 🔔에서 빠졌다)에서 먼저 생겼기 때문이다 — tab을 싣지 않는 기존 링크가 그대로
      // 동작한다. 지금 🔔이 만드는 링크는 모두 tab을 싣는다.
      // (readEnumParam은 모르는 값을 'all'로 떨구므로 그것도 기본값으로 접는다.)
      openApplicationTab={detailTabParam(sp.tab)}
    />
  );
}
