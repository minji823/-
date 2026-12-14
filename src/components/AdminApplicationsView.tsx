'use client';

import {
  CalendarDays,
  Check,
  ChevronsUpDown,
  ExternalLink,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  ActionsBox,
  clearFilterParams,
  FilterRow,
  isInteractiveClick,
  LIST_TABLE_MIN_HEIGHT,
  ListTableArea,
  PageNav,
  PageSizeSelect,
  SearchInput,
  setEnumParam,
  SortableHead,
  StickyColumnSurface,
  useFlagPreference,
  useListNavigation,
  usePageSizePreference,
  useStoredFlagSync,
  useStoredPageSizeSync,
} from '@/components/AdminListControls';
import { AdminStatCard } from '@/components/AdminStatCard';
import { ApplicantDetailDialog, type DetailTab } from '@/components/ApplicantDetailDialog';
import {
  ApplicantIdentityCell,
  ApplicantScheduleCell,
  ApplicantSocials,
  ApplicationStatusCell,
  ReturnContentCell,
  TransitionActions,
  useApplicationTransitions,
} from '@/components/ApplicantReviewParts';
import {
  ChangeRequestReviewDialog,
  type ChangeRequestTarget,
} from '@/components/ChangeRequestReviewDialog';
import { MannerTemperature } from '@/components/MannerTemperature';
import {
  ReservationActionButtons,
  ReservationStatusLine,
} from '@/components/ReservationRequestControls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { fromDateValue, toDateValue } from '@/components/ui/date-picker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsListBreak, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/components/ui/utils';
import { getApplicationReviewDetailAction } from '@/lib/actions/application-detail';
import { kstToday, shiftDay, type PageSize } from '@/lib/admin-list-params';
import {
  APPLICATION_STATUS_LABEL,
  APPLICATION_STATUSES,
  applicationFieldConfig,
  CAMPAIGN_TYPE_LABEL,
  CAMPAIGN_TYPES,
  campaignTypeAdminLabel,
  CITIES,
  CITY_LABEL,
  COMPLETED_STATUSES,
  IN_PROGRESS_STATUSES,
  splitStatusesByProgress,
  THEME_LABEL,
  THEMES,
  type ApplicantReviewView,
} from '@/lib/domain';
import type {
  AdminApplicationFilters,
  AdminApplicationRow,
  AdminApplicationsPage,
  CampaignOption,
} from '@/lib/queries/admin-applications';
import {
  applicationSortLabel,
  DEFAULT_APPLICATION_SORT,
  nextSort,
  sortColumn,
  sortDirection,
  type ApplicationSortColumn,
} from '@/lib/queries/application-sort';

// Cross-campaign applicant list. Same action set as the per-campaign screen —
// the difference is scope, server-side filtering, and that the full applicant
// record is fetched only when the detail dialog opens (the row DTO deliberately
// omits 연락처·블랙리스트 사유·검수 메모).
const PAGE_SIZE_STORAGE_KEY = 'campaignhub.admin.applications.pageSize';
// 「이용 예정만 보기」는 그 사람의 작업 방식이지 공유할 조건이 아니므로 페이지당
// 건수와 같은 자리(브라우저)에 기억해 두고, URL에 실어 서버 쿼리까지 반영한다.
const UPCOMING_STORAGE_KEY = 'campaignhub.admin.applications.upcomingOnly';

// 「모아보기」 칩 한 벌. 배열로 두는 이유는 **한 번에 하나만 켜지는 규칙** 때문이다 —
// 칩을 켤 때 나머지 param을 전부 지워야 하는데, JSX에 흩어 두면 새 칩을 더할 때마다
// 다른 칩의 onClick을 찾아 고쳐야 하고 하나만 빠뜨려도 조용히 둘이 함께 켜진다.
//
// 색은 화면 다른 곳의 신호와 이어 붙인다 — 일정 변경은 뱃지·[요청 검토] 버튼의
// 호박색, 취소·기한 경과는 상태 뱃지의 destructive, 아직 정상 진행 중인 둘은 primary.
const FOCUS_FILTERS: {
  param: string;
  // URL에 실릴 값. 끌 때는 param을 지우므로 이 값만 있으면 된다.
  value: string;
  label: string;
  isActive: (f: AdminApplicationFilters) => boolean;
  count: (r: AdminApplicationsPage) => number;
  onClass: string;
  offClass: string;
}[] = [
  {
    param: 'change',
    value: 'pending',
    label: '일정 변경 요청',
    isActive: (f) => f.changeRequest === 'pending',
    count: (r) => r.pendingChangeCount,
    onClass: 'border-amber-500 bg-amber-500 text-white hover:bg-amber-600 hover:text-white',
    offClass: 'border-amber-500 text-amber-700 hover:bg-amber-50 hover:text-amber-700',
  },
  {
    param: 'cancel',
    value: 'post_confirm',
    label: '확정 이후 취소',
    isActive: (f) => f.confirmedCancel === 'post_confirm',
    count: (r) => r.confirmedCancelCount,
    onClass:
      'border-destructive bg-destructive hover:bg-destructive/90 text-white hover:text-white',
    offClass: 'border-destructive text-destructive hover:text-destructive hover:bg-destructive/10',
  },
  {
    param: 'confirm',
    value: 'review',
    label: '확정 정보 검토',
    isActive: (f) => f.confirmationReview === 'pending',
    count: (r) => r.confirmationReviewCount,
    onClass:
      'border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground',
    offClass: 'border-primary text-primary hover:text-primary hover:bg-primary/10',
  },
  {
    param: 'review',
    value: '1',
    label: '리턴 검토 필요',
    isActive: (f) => Boolean(f.returnReview),
    count: (r) => r.returnReviewCount,
    onClass:
      'border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground',
    offClass: 'border-primary text-primary hover:text-primary hover:bg-primary/10',
  },
  {
    param: 'overdue',
    value: '1',
    label: '리턴 기한 경과',
    isActive: (f) => Boolean(f.returnOverdue),
    count: (r) => r.returnOverdueCount,
    onClass:
      'border-destructive bg-destructive hover:bg-destructive/90 text-white hover:text-white',
    offClass: 'border-destructive text-destructive hover:text-destructive hover:bg-destructive/10',
  },
];

export function AdminApplicationsView({
  result,
  filters,
  campaignOptions,
  today,
  openApplicationId,
  openApplicationTab,
}: {
  result: AdminApplicationsPage;
  filters: AdminApplicationFilters;
  campaignOptions: CampaignOption[];
  // KST 오늘(YYYY-MM-DD) — 이용일 셀의 D-day 기준.
  today: string;
  // 헤더 알림에서 지정해 넘어온 지원건. 마운트 시 그 건의 상세를 바로 연다.
  openApplicationId?: string;
  // 그 상세를 어느 탭으로 열지. 서버가 URL의 ?tab= 을 allow-list로 걸러 내려준다.
  openApplicationTab: DetailTab;
}) {
  const router = useRouter();
  const { pending: navPending, setFilter, setPage, hrefForPage } = useListNavigation();
  const { stored, remember } = usePageSizePreference(PAGE_SIZE_STORAGE_KEY);
  useStoredPageSizeSync(stored, setFilter);
  const { stored: storedUpcoming, remember: rememberUpcoming } =
    useFlagPreference(UPCOMING_STORAGE_KEY);
  useStoredFlagSync('upcoming', storedUpcoming, setFilter);

  const { pending: mutating, dispatchTransition } = useApplicationTransitions();

  const [reviewTarget, setReviewTarget] = useState<ChangeRequestTarget | null>(null);

  // 목록 DTO는 좁으므로 상세는 열 때 서버에서 가져온다.
  const [detail, setDetail] = useState<ApplicantReviewView | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  // 상세를 **어느 탭으로 열지**. 리턴을 겨냥해 들어온 경로(「리턴 확인하기」·헤더 알림
  // 딥링크)에서만 채우고, 그 밖(행 클릭·이름 클릭)은 비워 둬 신청 정보부터 보여준다.
  // 상세가 상태를 보고 탭을 추측하지 않으므로(ApplicantDetailDialog의 defaultTab),
  // **의도한 탭은 부르는 쪽이 반드시 실어 보내야 한다.**
  const [detailTab, setDetailTab] = useState<DetailTab | undefined>(undefined);

  const openDetail = async (applicationId: string, tab?: DetailTab) => {
    // 로딩 중인 행이 있으면 다른 행 클릭을 무시한다 — 늦게 도착한 응답이
    // 나중에 연 모달을 덮어쓰는 걸 막는다.
    if (loadingDetailId !== null) return;
    setLoadingDetailId(applicationId);
    const res = await getApplicationReviewDetailAction(applicationId);
    setLoadingDetailId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setDetailTab(tab);
    setDetail(res.view);
  };

  // 「모아보기」 칩의 건수는 여기서 풀지 않는다 — FOCUS_FILTERS의 각 항목이
  // result에서 자기 것을 직접 읽는다(칩을 더할 때 고칠 자리가 한 곳이도록).
  const { rows, total, statusCounts, page, pageSize, totalPages } = result;
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = (page - 1) * pageSize + rows.length;

  const allCount = APPLICATION_STATUSES.reduce((sum, s) => sum + statusCounts[s], 0);
  const inProgressCount = IN_PROGRESS_STATUSES.reduce((sum, s) => sum + statusCounts[s], 0);
  // 기자단의 지급 완료도 「완료」 카드에 든다 — 빠지면 카드 합이 전체와 어긋난다.
  const completedCount = COMPLETED_STATUSES.reduce((sum, s) => sum + statusCounts[s], 0);

  const changePageSize = (size: PageSize) => {
    remember(size);
    setFilter((params) => params.set('size', String(size)));
  };

  const toggleUpcoming = () => {
    const next = !filters.upcomingOnly;
    rememberUpcoming(next);
    setFilter((params) => {
      if (next) params.set('upcoming', '1');
      else params.delete('upcoming');
    });
  };

  // 일괄 초기화. 기억해 둔 값도 같이 꺼야 한다 — URL에서만 지우면
  // useStoredFlagSync가 곧바로 다시 붙여 토글이 켜진 채로 되돌아온다.
  const resetAll = () => {
    rememberUpcoming(false);
    setFilter(clearFilterParams);
  };

  // 헤더 🔔에서 넘어온 건을 바로 펼친다. 목록으로만 보내면 "무슨 일이 생겼다"는
  // 신호만 주고 **찾는 일은 운영자 몫**으로 남아 알림이 반쪽이 된다.
  //
  // 연 뒤에는 URL에서 파라미터를 지운다 — 남겨두면 창을 닫고 새로고침하거나 뒤로
  // 돌아올 때마다 같은 창이 다시 열린다. setFilter는 replace라 히스토리도 쌓이지 않는다.
  // ref로 한 번만 시도한다: 파라미터를 지우는 동안 effect가 다시 돌아 두 번 열리는 것을
  // 막고, 사용자가 창을 닫은 뒤 목록을 다시 조회해도 되살아나지 않는다.
  const autoOpenedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!openApplicationId || autoOpenedRef.current === openApplicationId) return;
    autoOpenedRef.current = openApplicationId;
    // 알림 종류마다 봐야 할 곳이 달라 탭을 URL로 받는다 — 일정 변경은 일정 탭,
    // 확정 이후 취소는 「신청 정보」(끝난 건에서 「취소 철회」가 있는 탭)다.
    void openDetail(openApplicationId, openApplicationTab);
    setFilter((params) => {
      params.delete('application');
      params.delete('tab');
    });
    // openDetail·setFilter는 매 렌더 새로 만들어지므로 의존성에 넣지 않는다 —
    // 넣으면 위 ref가 막아주더라도 effect가 불필요하게 반복 실행된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openApplicationId]);

  const selectedCampaign = campaignOptions.find((c) => c.id === filters.campaignId) ?? null;

  // 이용일 칼럼 헤더. 이 표는 여러 캠페인의 행이 섞이므로 행마다 헤더를 바꿀 수
  // 없다 — 필터가 타입을 하나로 고정했을 때(특정 캠페인 선택 또는 타입 필터)만 그
  // 타입의 라벨을 쓰고, 섞여 있으면 중립적인 `이용일`을 둔다(기간 필터의 대상
  // 셀렉트와 같은 말이어야 둘이 같은 축이라는 게 읽힌다).
  const pinnedType = selectedCampaign?.campaignType ?? filters.campaignType;
  const scheduleHeader = pinnedType ? applicationFieldConfig(pinnedType).visitDateLabel : '이용일';

  // 헤더 클릭 한 번 = 그 칼럼으로 정렬(비활성이었다면) 또는 방향 반전.
  const toggleSort = (column: ApplicationSortColumn) => {
    const next = nextSort(filters.sort, column);
    setFilter((params) => {
      if (next === DEFAULT_APPLICATION_SORT) params.delete('sort');
      else params.set('sort', next);
    });
  };

  const sortIndicatorFor = (column: ApplicationSortColumn) =>
    sortColumn(filters.sort) === column ? sortDirection(filters.sort) : 'none';

  const sortLabel = applicationSortLabel(filters.sort, scheduleHeader);

  // 상태 필터 두 줄. 라벨·건수를 여기서 한 번 만들고 분배만 맡긴다 — 두 줄을 각각
  // 손으로 적으면 상태를 추가할 때 어느 줄에도 안 넣어 필터에서 사라질 수 있다.
  // 여러 캠페인이 섞이는 화면이라 기본 라벨을 쓴다(기자단의 `제출 완료`는 쓰지 않는다).
  const statusRows = splitStatusesByProgress([
    { value: 'all' as const, label: `전체 (${allCount})` },
    ...APPLICATION_STATUSES.map((s) => ({
      value: s,
      label: `${APPLICATION_STATUS_LABEL[s]} (${statusCounts[s]})`,
    })),
  ]);

  const busy = navPending || mutating;

  return (
    // 헤더·통계·필터는 디자인 기준 폭(container), 표만 ListTableArea로 뷰포트 폭을 쓴다.
    <div className="space-y-8 py-8">
      <div className="container mx-auto space-y-8 px-4">
        <div>
          <h2 className="mb-2">전체 지원 내역</h2>
          <p className="text-muted-foreground text-sm">
            모든 캠페인의 지원 내역을 한 화면에서 검토하고 상태를 변경합니다. 삭제된 캠페인의 지원
            내역은 삭제된 캠페인 화면에서 확인하세요.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
          <AdminStatCard label="전체 지원자" value={allCount} />
          <AdminStatCard
            label="검토 대기"
            value={statusCounts.pending}
            valueClassName="text-yellow-600"
          />
          <AdminStatCard label="진행 중" value={inProgressCount} valueClassName="text-blue-600" />
          <AdminStatCard
            label="리턴 검수 중"
            value={statusCounts.under_review}
            valueClassName="text-purple-600"
          />
          <AdminStatCard label="완료" value={completedCount} valueClassName="text-success" />
          <AdminStatCard
            label="취소"
            value={statusCounts.cancelled}
            valueClassName="text-destructive"
          />
        </div>

        <Card className="gap-1">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3">
            <CardTitle className="text-sm">필터</CardTitle>
            <Button variant="ghost" size="sm" onClick={resetAll}>
              <RotateCcw className="mr-1 h-4 w-4" />
              일괄 초기화
            </Button>
          </CardHeader>
          <CardContent className="space-y-2 pb-4">
            <FilterRow label="검색">
              <SearchInput
                value={filters.q ?? ''}
                onCommit={(next) =>
                  setFilter((params) => {
                    if (next) params.set('q', next);
                    else params.delete('q');
                  })
                }
                placeholder="지원자명 · 이메일 · 연락처"
                ariaLabel="지원자명, 이메일 또는 연락처 검색"
              />
            </FilterRow>

            <FilterRow label="캠페인">
              <div className="flex flex-wrap items-center gap-2">
                <CampaignFilterCombobox
                  options={campaignOptions}
                  selected={selectedCampaign}
                  onSelect={(id) =>
                    setFilter((params) => {
                      if (id) params.set('campaign', id);
                      else params.delete('campaign');
                    })
                  }
                />
                {selectedCampaign && (
                  <Button asChild variant="ghost" size="sm">
                    <Link href={`/admin/applicants/${selectedCampaign.id}?from=applications`}>
                      <ExternalLink className="h-3 w-3" />이 캠페인 지원내역 보기
                    </Link>
                  </Button>
                )}
              </div>
            </FilterRow>

            <FilterRow label="캠페인 타입">
              <Tabs
                value={filters.campaignType ?? 'all'}
                onValueChange={(v) => setFilter((p) => setEnumParam(p, 'type', v))}
              >
                <TabsList wrap>
                  <TabsTrigger value="all">전체</TabsTrigger>
                  {CAMPAIGN_TYPES.map((t) => (
                    <TabsTrigger key={t} value={t}>
                      {CAMPAIGN_TYPE_LABEL[t]}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </FilterRow>

            <FilterRow label="지역">
              <Tabs
                value={filters.city ?? 'all'}
                onValueChange={(v) => setFilter((p) => setEnumParam(p, 'city', v))}
              >
                <TabsList wrap>
                  <TabsTrigger value="all">전체</TabsTrigger>
                  {CITIES.map((c) => (
                    <TabsTrigger key={c} value={c}>
                      {CITY_LABEL[c]}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </FilterRow>

            <FilterRow label="테마">
              <Tabs
                value={filters.theme ?? 'all'}
                onValueChange={(v) => setFilter((p) => setEnumParam(p, 'theme', v))}
              >
                <TabsList wrap>
                  <TabsTrigger value="all">전체</TabsTrigger>
                  {THEMES.map((t) => (
                    <TabsTrigger key={t} value={t}>
                      {THEME_LABEL[t]}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </FilterRow>

            {/* 기간과 「이용 예정만 보기」는 둘 다 이용일 축을 좁히는 조건이라
                한 줄에 둔다 — 따로 떨어져 있으면 같은 축을 두 군데서 만지게 된다. */}
            <FilterRow label="기간">
              <div className="flex flex-wrap items-center gap-2">
                <DateRangeFilter filters={filters} setFilter={setFilter} />
                <span aria-hidden className="bg-border mx-1 hidden h-4 w-px sm:block" />
                <Button
                  type="button"
                  variant={filters.upcomingOnly ? 'default' : 'outline'}
                  size="sm"
                  className="h-8"
                  onClick={toggleUpcoming}
                  aria-pressed={filters.upcomingOnly}
                >
                  <Check className="mr-1 h-4 w-4" />
                  이용 예정만 보기
                </Button>
                <span className="text-muted-foreground text-xs">
                  {filters.upcomingOnly
                    ? '이용일이 오늘 이후인 건만 표시됩니다.'
                    : '이용일이 지난 건을 숨깁니다.'}
                </span>
              </div>
            </FilterRow>

            <FilterRow label="신청 상태">
              <Tabs
                value={filters.status ?? 'all'}
                // 상태를 고르면 모아보기 칩이 풀린다 — 아래 칩과 **서로 배타**다.
                // 다섯 칩 중 넷이 자기 상태를 조건에 품고 있어(취소·확정정보 검토·
                // 리턴 검토·리턴 기한 경과), 다른 상태를 함께 걸면 교집합이 비어
                // 결과가 0건이 된다. 「해당 건이 없다」로 읽히는 빈 목록을 만들지
                // 않으려고 한쪽을 고르면 다른 쪽을 놓는다.
                onValueChange={(v) =>
                  setFilter((p) => {
                    for (const f of FOCUS_FILTERS) p.delete(f.param);
                    setEnumParam(p, 'status', v);
                  })
                }
              >
                {/* 상태가 12개라 한 줄에 담기지 않는다. 폭에 맡겨 흘리는 대신
                    진행 중 / 종료 두 줄로 못박는다 — 경계가 화면 폭마다 옮겨
                    다니면 찾던 상태가 매번 다른 자리에 있다. */}
                <TabsList wrap>
                  {statusRows.ongoing.map((s) => (
                    <TabsTrigger key={s.value} value={s.value}>
                      {s.label}
                    </TabsTrigger>
                  ))}
                  <TabsListBreak />
                  {statusRows.ended.map((s) => (
                    <TabsTrigger key={s.value} value={s.value}>
                      {s.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </FilterRow>

            {/* 「모아보기」 — 위의 필터들과 성격이 달라 맨 아래에 따로 묶는다.
                위는 **찾는 조건**(어느 캠페인·언제·어느 상태)이고, 여기는 **운영자가
                손대야 하는 건**을 한자리에 모으는 곳이다. 바로 위에 신청 상태를 둔
                것은 둘이 같은 축이라서다 — 하나를 고르면 다른 하나가 풀린다.

                **한 번에 하나만 켜진다**(2026-09-18) — 칩끼리도, 바로 위 신청 상태와도.
                다섯 중 넷이 자기 상태를 조건에 품고 있어(취소·확정정보 검토·리턴 검토·
                리턴 기한 경과) 다른 조건과 AND로 걸면 교집합이 비는데, 그 빈 목록은
                "해당 건이 없구나"로 읽힌다. 조합이 의미를 갖는 경우가 없으므로 아예
                라디오처럼 둔다.

                딱 하나 잃는 것: 「일정 변경 요청」은 상태를 품지 않는 관계 조건이라
                원래는 상태와 함께 걸 수 있었다(예: 선정됨 + 요청 중). 다섯 칩의 동작이
                갈리는 것보다 한 가지 조합을 잃는 편이 낫다고 봤다 — 어느 칩이 상태와
                겹치는지 운영자가 외워야 하는 규칙이 생기기 때문이다.

                다섯 중 「리턴 검토 필요」만 상태 탭(`리턴 검수중`)과 같은 집합이다.
                알고 넣었다 — 손대야 할 일을 모으는 자리에 리턴만 빠져 있으면 매번
                상태 탭으로 건너가야 한다. */}
            <div className="mt-1 border-t pt-3">
              <FilterRow label="모아보기">
                <div className="flex flex-wrap items-center gap-2">
                  {FOCUS_FILTERS.map((f) => {
                    const active = f.isActive(filters);
                    return (
                      <Button
                        key={f.param}
                        type="button"
                        variant="outline"
                        size="sm"
                        className={active ? f.onClass : f.offClass}
                        aria-pressed={active}
                        onClick={() =>
                          setFilter((params) => {
                            // 다른 모아보기 조건은 무조건 지운다 — 켜는 경우든 끄는
                            // 경우든 결과는 "이것 하나만" 또는 "아무것도 없음"이다.
                            for (const other of FOCUS_FILTERS) params.delete(other.param);
                            // 신청 상태도 함께 「전체」로 돌린다. 칩 넷이 자기 상태를
                            // 품고 있어 다른 상태가 걸려 있으면 결과가 0건이 되는데,
                            // 그 빈 목록은 「해당 건이 없다」로 읽힌다.
                            params.delete('status');
                            if (!active) params.set(f.param, f.value);
                          })
                        }
                      >
                        {f.label} ({f.count(result)})
                      </Button>
                    );
                  })}
                </div>
              </FilterRow>
            </div>
          </CardContent>
        </Card>
      </div>

      <ListTableArea>
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="min-w-0 space-y-1.5">
              <CardTitle>지원 내역 ({total})</CardTitle>
              <CardDescription>
                {total > 0
                  ? `전체 ${total}건 중 ${rangeStart}–${rangeEnd}번째${
                      totalPages > 1 ? ` (${page}/${totalPages} 페이지)` : ''
                    } · ${sortLabel}`
                  : '조건에 맞는 지원 내역이 없습니다.'}
              </CardDescription>
            </div>
            <PageSizeSelect value={pageSize} onChange={changePageSize} />
          </CardHeader>
          <CardContent>
            {/* 행 수가 줄어도 표 자리는 유지한다 — 문서가 짧아지며 스크롤이
                튀는 것을 막는다(LIST_TABLE_MIN_HEIGHT 참고). */}
            <div className={cn('flex flex-col', LIST_TABLE_MIN_HEIGHT)}>
              {total === 0 ? (
                <div className="text-muted-foreground flex flex-1 items-center justify-center text-center">
                  {filters.q
                    ? `"${filters.q}" 검색 결과가 없습니다.`
                    : '조건에 맞는 지원 내역이 없습니다.'}
                </div>
              ) : (
                // 칼럼 폭을 손볼 때의 규칙 — **min-w는 아래 w-[..]의 합과 같게 유지한다.**
                // 표는 w-full이라 넓은 화면에서는 어차피 늘어나고, min-w는 "이보다 좁아지면
                // 가로 스크롤을 받아들인다"는 하한이다. 합보다 크면 table-fixed가 남는 폭을
                // 비율로 나눠 지정한 값이 근사치가 되고, 합보다 작으면 좁은 화면에서 칼럼이
                // 찌그러져 `2026-09-18 14:00` 같은 값이 잘린다.
                //
                // 목표는 이 하한을 **디자인 기준 폭(container = 1280px) 아래로** 두는 것이다.
                // 그러면 흔한 화면에서 가로 스크롤이 아예 안 난다. 지금 합계 1140px.
                // (이용일·신청일은 날짜만 담아 좁게 두고, 남는 폭은 내용이 긴 칼럼에 준다.)
                // 칼럼을 넓혀야 하면 먼저 다른 칼럼에서 덜어내 이 선을 지킨다 — 정말 안 되면
                // 표 영역 상한(container-table = 1600px)까지 늘릴 수는 있다.
                //
                // **가로 스크롤 경로는 계속 열어 둔다.** 지금 1280 안에 든다고 sticky 작업
                // 칼럼을 걷어내면 안 된다 — 칼럼이 늘어 다시 넘어갈 수 있고, 노트북·분할
                // 화면처럼 좁은 뷰포트에서는 이 폭으로도 이미 넘친다. 그 순간 행마다 액션을
                // 찾아 끝까지 밀어야 하는 상황이 그대로 돌아온다.
                // (이용일 칼럼에 D-day 뱃지를 안 붙이는 것도 이 선을 지키려는 선택이다.)
                <Table className="min-w-[1140px] table-fixed">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-[130px]">지원자</TableHead>
                      <TableHead className="w-[170px]">캠페인</TableHead>
                      <TableHead className="w-[60px]">매너 온도</TableHead>
                      <TableHead className="w-[180px]">소셜미디어 정보</TableHead>
                      {/* 라벨이 길어질 수 있어(`컨텐츠 발행 가능일`) 기본 nowrap을 푼다.
                          폭은 `2026-09-18 14:00`(이용 시간까지 있는 행) 기준 — 시간이 붙으면
                          약 109px이라 p-2 패딩까지 125px가 필요하다. */}
                      <SortableHead
                        className="w-[110px] leading-tight whitespace-normal"
                        label={scheduleHeader}
                        indicator={sortIndicatorFor('visit')}
                        ariaLabel={`${scheduleHeader} 정렬: ${sortLabel}. 클릭하여 변경`}
                        onToggle={() => toggleSort('visit')}
                      />
                      <SortableHead
                        className="w-[90px]"
                        label="신청일"
                        indicator={sortIndicatorFor('applied')}
                        ariaLabel={`신청일 정렬: ${sortLabel}. 클릭하여 변경`}
                        onToggle={() => toggleSort('applied')}
                      />
                      {/* 헤더가 거는 축은 리턴 마감(contentDueAt)이다. 라벨을
                        `마감일`로 바꾸지 않는 이유 — 이 칼럼은 여전히 리턴 제출
                        상태 칼럼이고(제출된 건은 `리턴 확인하기` + 검수 뱃지), 마감일은
                        그중 대기 건의 표현일 뿐이다. */}
                      <SortableHead
                        className="w-[130px]"
                        label="리턴 제출"
                        indicator={sortIndicatorFor('due')}
                        ariaLabel={`리턴 마감일 정렬: ${sortLabel}. 클릭하여 변경`}
                        onToggle={() => toggleSort('due')}
                      />
                      <TableHead className="w-[110px]">상태</TableHead>
                      <TableHead className="sticky right-0 z-20 w-[160px] p-0 text-right">
                        <StickyColumnSurface />
                        <div className="relative flex h-10 items-center justify-end px-3 font-medium">
                          작업
                        </div>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  {/* 네비게이션 중에는 본문만 흐리게 — 페이지 전체를 비우면 필터
                  클릭마다 화면이 깜빡인다. */}
                  <TableBody
                    aria-busy={navPending}
                    className={cn(navPending && 'pointer-events-none opacity-60')}
                  >
                    {rows.map((row) => (
                      <TableRow
                        key={row.applicationId}
                        // 행 아무 데나 클릭하면 상세. 셀 안의 링크·버튼(캠페인 이동,
                        // 소셜 바로가기, 리턴 확인하기, 상태 전이)은 각자의 동작을 유지한다.
                        // relative는 로딩 오버레이가 행 전체를 덮기 위한 기준점.
                        className={cn(
                          'group/row relative cursor-pointer',
                          loadingDetailId === row.applicationId && 'pointer-events-none',
                        )}
                        aria-busy={loadingDetailId === row.applicationId}
                        onClick={(e) => {
                          if (!isInteractiveClick(e)) openDetail(row.applicationId);
                        }}
                      >
                        <TableCell>
                          {/* 상세를 여는 동안 그 행만 덮는다. 오버레이는 정적 셀
                            안에 두어 inset-0이 행(relative)을 기준으로 잡히고,
                            z-20으로 sticky 작업 칼럼(z-10) 위까지 덮는다. */}
                          {loadingDetailId === row.applicationId && (
                            <div className="bg-card/70 absolute inset-0 z-20 flex items-center justify-center gap-2 backdrop-blur-[1px]">
                              <Loader2 className="text-muted-foreground h-4 w-4 animate-spin" />
                              <span className="text-muted-foreground text-sm">
                                지원자 정보를 불러오는 중…
                              </span>
                            </div>
                          )}
                          <ApplicantIdentityCell
                            name={row.influencer.name}
                            email={row.influencer.email}
                            socials={row.influencer.verifiedSocials}
                            blacklisted={row.blacklisted}
                            rejoin={row.rejoin}
                            onOpenDetail={() => openDetail(row.applicationId)}
                          />
                        </TableCell>
                        <TableCell>
                          <Link
                            href={`/admin/applicants/${row.campaign.id}?from=applications`}
                            className="hover:text-primary block truncate font-medium hover:underline"
                          >
                            {row.campaign.title}
                          </Link>
                          <div className="mt-0.5 flex items-center gap-1">
                            <Badge
                              variant="outline"
                              className="px-1 py-0 text-[10px] whitespace-nowrap"
                            >
                              {campaignTypeAdminLabel(
                                row.campaign.campaignType,
                                row.campaign.paidArticleKind,
                              )}
                            </Badge>
                            <Badge variant="outline" className="px-1 py-0 text-[10px]">
                              {CITY_LABEL[row.campaign.city]}
                            </Badge>
                            {row.pendingChangeRequest && (
                              <Badge className="bg-amber-500 px-1.5 py-0 text-[10px] font-semibold text-white hover:bg-amber-500">
                                일정 변경 요청 중
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {row.influencer.mannerScore !== null ? (
                            <MannerTemperature score={row.influencer.mannerScore} compact />
                          ) : (
                            <span className="text-muted-foreground text-sm">—</span>
                          )}
                        </TableCell>
                        {/* 소셜 정보는 여러 줄이 될 수 있으므로 셀의 기본 nowrap을 풀고 상단 정렬. */}
                        <TableCell className="align-top whitespace-normal">
                          <ApplicantSocials socials={row.influencer.verifiedSocials} />
                        </TableCell>
                        <TableCell>
                          <ApplicantScheduleCell
                            visitDate={row.visitDate}
                            applicantTime={row.applicantTime}
                            numAdults={row.numAdults}
                            numChildren={row.numChildren}
                            campaignType={row.campaign.campaignType}
                            today={today}
                          />
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {row.appliedAt}
                        </TableCell>
                        <TableCell>
                          <ReturnContentCell
                            status={row.status}
                            returnContent={row.returnContent}
                            contentDueAt={row.contentDueAt}
                            today={today}
                            onOpenReturn={() => openDetail(row.applicationId, 'return')}
                          />
                        </TableCell>
                        <TableCell>
                          <ApplicationStatusCell
                            status={row.status}
                            campaignType={row.campaign.campaignType}
                            paysFee={row.campaign.paysFee}
                            confirmedByAdmin={row.confirmedByAdmin}
                            confirmationReviewStatus={row.confirmationReviewStatus}
                            contentDueAt={row.contentDueAt}
                          />
                          {/* Lark 예약 요청 발송 상태 — 상태 뱃지 아래에 붙인다. */}
                          {row.reservation && (
                            <div className="mt-1.5">
                              <ReservationStatusLine state={row.reservation} />
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="sticky right-0 z-10 p-0 text-right">
                          <StickyColumnSurface />
                          <ActionsBox>
                            {row.pendingChangeRequest && (
                              <Button
                                size="sm"
                                className="bg-amber-500 text-white hover:bg-amber-600"
                                onClick={() => setReviewTarget(toReviewTarget(row))}
                              >
                                요청 검토
                              </Button>
                            )}
                            {row.reservation && (
                              <ReservationActionButtons
                                applicationId={row.applicationId}
                                state={row.reservation}
                              />
                            )}
                            <TransitionActions
                              status={row.status}
                              campaignType={row.campaign.campaignType}
                              paysFee={row.campaign.paysFee}
                              pending={busy}
                              onTransition={(to) =>
                                dispatchTransition(
                                  row.applicationId,
                                  row.status,
                                  to,
                                  row.campaign.campaignType,
                                  row.campaign.paysFee,
                                )
                              }
                            />
                          </ActionsBox>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>

            {totalPages > 1 && (
              <PageNav
                current={page}
                total={totalPages}
                hrefForPage={hrefForPage}
                onNavigate={setPage}
              />
            )}
          </CardContent>
        </Card>
      </ListTableArea>

      {detail && (
        <ApplicantDetailDialog
          view={detail}
          pending={mutating}
          viewerRole="admin"
          readOnly={false}
          initialTab={detailTab}
          onClose={() => setDetail(null)}
          onTransition={(to) => {
            dispatchTransition(
              detail.application.id,
              detail.application.status,
              to,
              detail.campaignType,
              detail.paysFee,
            );
            setDetail(null);
          }}
          onReviewed={() => setDetail(null)}
        />
      )}

      <ChangeRequestReviewDialog
        target={reviewTarget}
        onClose={() => setReviewTarget(null)}
        onProcessed={() => {
          setReviewTarget(null);
          // 승인/거절 후 목록·건수가 서버에서 다시 계산되어야 한다.
          router.refresh();
        }}
      />
    </div>
  );
}

// 목록 행에서 검토 창이 필요한 값만 추린다. 요청이 없는 행은 버튼 자체를
// 그리지 않으므로 여기 오지 않는다.
function toReviewTarget(row: AdminApplicationRow): ChangeRequestTarget {
  return {
    applicantName: row.influencer.name,
    campaignTitle: row.campaign.title,
    collectsApplicantTime: row.campaign.collectsApplicantTime,
    visitWindow: row.campaign.visitWindow,
    status: row.status,
    campaignType: row.campaign.campaignType,
    currentVisitDate: row.visitDate,
    currentApplicantTime: row.applicantTime,
    request: row.pendingChangeRequest!,
  };
}

// 캠페인은 수백 건까지 늘어나므로 검색 가능한 콤보박스로 고른다. 옵션이 수천을
// 넘어가면 CommandInput을 서버 검색으로 바꿔야 한다(그 전까진 20KB 남짓이라 전량
// 내려도 무해하다).
function CampaignFilterCombobox({
  options,
  selected,
  onSelect,
}: {
  options: CampaignOption[];
  selected: CampaignOption | null;
  onSelect: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="h-8 w-[280px] justify-between font-normal"
        >
          <span className="truncate">{selected ? selected.title : '전체 캠페인'}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[340px] p-0" align="start">
        <Command>
          <CommandInput placeholder="캠페인 제목 검색" />
          <CommandList className="max-h-[320px]">
            <CommandEmpty>일치하는 캠페인이 없습니다.</CommandEmpty>
            <CommandItem
              value="전체 캠페인"
              onSelect={() => {
                onSelect(null);
                setOpen(false);
              }}
            >
              <Check className={cn('mr-2 h-4 w-4', selected ? 'opacity-0' : 'opacity-100')} />
              전체 캠페인
            </CommandItem>
            {options.map((c) => (
              <CommandItem
                key={c.id}
                // cmdk는 value 문자열로 필터링한다 — 타입·지역 라벨을 함께 넣어
                // "푸꾸옥"이나 "체험단"으로도 찾을 수 있게 한다.
                value={`${c.title} ${CAMPAIGN_TYPE_LABEL[c.campaignType]} ${CITY_LABEL[c.city]}`}
                onSelect={() => {
                  onSelect(c.id);
                  setOpen(false);
                }}
              >
                <Check
                  className={cn(
                    'mr-2 h-4 w-4 shrink-0',
                    selected?.id === c.id ? 'opacity-100' : 'opacity-0',
                  )}
                />
                <span className="min-w-0">
                  <span className="block truncate">{c.title}</span>
                  {/* 제목이 같은 캠페인이 흔하므로 분류를 함께 보여 구분한다. */}
                  <span className="text-muted-foreground block text-xs">
                    {CAMPAIGN_TYPE_LABEL[c.campaignType]} · {CITY_LABEL[c.city]}
                  </span>
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// 대상 날짜 필드(이용일/신청일) + 기간 하나. 필드를 고르게 하면 날짜 입력을 두
// 벌 두지 않아도 된다.
function DateRangeFilter({
  filters,
  setFilter,
}: {
  filters: AdminApplicationFilters;
  setFilter: (mutate: (params: URLSearchParams) => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const { from, to } = filters;

  // 달력 선택은 초안으로만 들고 있다가 [적용]에서 한 번에 커밋한다 — 클릭마다
  // 커밋하면 시작일만 고른 순간에도 조회가 돌아, 기간 하나를 고르는 데 두 번
  // 기다리게 된다.
  const [draft, setDraft] = useState<{ from?: string; to?: string }>({ from, to });

  // 팝오버를 열 때마다 현재 확정값에서 다시 시작한다(적용하지 않고 닫은 초안이
  // 다음 번에 남아 있으면 무엇이 적용된 상태인지 알 수 없다).
  const openChange = (next: boolean) => {
    if (next) setDraft({ from, to });
    setOpen(next);
  };

  const applyRange = (nextFrom?: string, nextTo?: string) => {
    setFilter((params) => {
      if (nextFrom) params.set('from', nextFrom);
      else params.delete('from');
      if (nextTo) params.set('to', nextTo);
      else params.delete('to');
    });
  };

  // 프리셋은 브라우저 타임존이 아니라 KST 기준 — 해외에서 접속한 운영자가
  // 데이터와 다른 '오늘'을 보면 안 된다.
  const today = kstToday();
  const presets: { label: string; from: string; to: string }[] = [
    { label: '오늘', from: today, to: today },
    { label: '최근 7일', from: shiftDay(today, -6), to: today },
    { label: '최근 30일', from: shiftDay(today, -29), to: today },
    { label: '이번 달', from: `${today.slice(0, 7)}-01`, to: today },
  ];

  const label = from || to ? `${from ?? '처음'} ~ ${to ?? '오늘'}` : '기간 선택';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={filters.dateField}
        onValueChange={(v) =>
          setFilter((params) => {
            // 기본값(이용일)은 URL에서 뺀다.
            if (v === 'visit') params.delete('dateField');
            else params.set('dateField', v);
          })
        }
      >
        <SelectTrigger className="h-8 w-[100px]" aria-label="기간 적용 대상">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="visit">이용일</SelectItem>
          <SelectItem value="applied">신청일</SelectItem>
        </SelectContent>
      </Select>

      <Popover open={open} onOpenChange={openChange}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 font-normal">
            <CalendarDays className="mr-1 h-4 w-4" />
            {label}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="flex w-auto flex-col items-center p-0" align="start">
          <div className="flex flex-wrap border-b p-2">
            {presets.map((p) => (
              <Button
                key={p.label}
                variant="ghost"
                size="sm"
                className="text-xs"
                onClick={() => {
                  applyRange(p.from, p.to);
                  setOpen(false);
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
          {/* 날짜 변환은 date-picker의 헬퍼로 통일한다. toISOString()을 쓰면
              react-day-picker가 주는 로컬 자정 Date가 KST에서 전날로 밀린다. */}
          <Calendar
            mode="range"
            defaultMonth={fromDateValue(draft.from ?? from)}
            selected={{ from: fromDateValue(draft.from), to: fromDateValue(draft.to) }}
            onSelect={(range) =>
              setDraft({
                from: range?.from ? toDateValue(range.from) : undefined,
                to: range?.to ? toDateValue(range.to) : undefined,
              })
            }
          />
          <div className="flex w-full items-center justify-between gap-2 border-t p-2">
            <span className="text-muted-foreground px-1 text-xs">
              {draft.from || draft.to
                ? `${draft.from ?? '처음'} ~ ${draft.to ?? '오늘'}`
                : '기간을 선택하세요'}
            </span>
            <Button
              size="sm"
              className="h-8"
              disabled={!draft.from && !draft.to}
              onClick={() => {
                applyRange(draft.from, draft.to);
                setOpen(false);
              }}
            >
              적용
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      {(from || to) && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground h-8"
          onClick={() => applyRange(undefined, undefined)}
        >
          <X className="mr-1 h-3.5 w-3.5" />
          기간 해제
        </Button>
      )}
    </div>
  );
}
