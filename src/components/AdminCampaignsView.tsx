'use client';

import {
  Archive,
  Ban,
  CheckCircle,
  Clipboard,
  Copy,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import {
  ActionsBox,
  clearFilterParams,
  FilterRow,
  ListTableArea,
  PageNav,
  PageSizeSelect,
  SearchInput,
  setEnumParam,
  SortableHead,
  StickyColumnSurface,
  useListNavigation,
  usePageSizePreference,
  useStoredPageSizeSync,
  type SortIndicator,
} from '@/components/AdminListControls';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/components/ui/utils';
import {
  approveCampaignAction,
  closeCampaignAction,
  deleteCampaignsAction,
  rejectCampaignAction,
  toggleCampaignVisibilityAction,
} from '@/lib/actions/campaigns';
import type { PageSize } from '@/lib/admin-list-params';
import {
  CAMPAIGN_STATUS_LABEL,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPE_LABEL,
  CAMPAIGN_TYPES,
  campaignClosureReason,
  campaignTypeAdminLabel,
  CITIES,
  CITY_LABEL,
  THEME_LABEL,
  THEMES,
  type CampaignStatus,
} from '@/lib/domain';
import type {
  AdminCampaignFilters,
  AdminCampaignListRow,
  AdminCampaignsPage,
  CampaignSort,
} from '@/lib/queries/admin-campaigns';

// Unified admin campaign list. Filtering, sorting and pagination all run on the
// server with the URL as the single source of truth — this component only
// renders the current page and pushes URL changes.
const PAGE_SIZE_STORAGE_KEY = 'campaignhub.admin.campaigns.pageSize';

// 페이지가 바뀌어 선택이 무효해졌을 때 돌려줄 빈 집합. 렌더마다 새로 만들면
// 참조가 계속 달라진다.
const EMPTY_SELECTION: ReadonlySet<string> = new Set();

const STATUS_BADGE_VARIANT: Record<
  CampaignStatus,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  pending_review: 'secondary',
  active: 'default',
  closed: 'secondary',
  rejected: 'destructive',
};

export function AdminCampaignsView({
  result,
  filters,
  today,
}: {
  result: AdminCampaignsPage;
  filters: AdminCampaignFilters;
  // KST 오늘(YYYY-MM-DD). 서버 페이지가 kstToday()로 계산해 내려준다 — 「기간 만료」
  // 뱃지의 기준일이라 클라이언트에서 잡으면 자정 경계에서 SSR과 어긋난다.
  today: string;
}) {
  const { pending: navPending, setFilter, setPage, hrefForPage } = useListNavigation();
  const [mutating, startMutation] = useTransition();
  const { stored, remember } = usePageSizePreference(PAGE_SIZE_STORAGE_KEY);

  // Applies a remembered page size to the URL so the server query honours it.
  useStoredPageSizeSync(stored, setFilter);

  const { rows, total, page, pageSize, totalPages } = result;
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = (page - 1) * pageSize + rows.length;

  // 선택은 **현재 페이지 범위 안에서만** 유지한다. 페이지·필터가 바뀌면 보이지
  // 않는 행이 선택된 채로 남는데, 삭제처럼 되돌리기 부담이 있는 동작에서 그건
  // 위험하다. 렌더 중 키 비교로 리셋해 effect 한 번 더 도는 것도 피한다.
  const pageKey = rows.map((r) => r.id).join(',');
  const [selection, setSelection] = useState<{ key: string; ids: Set<string> }>({
    key: pageKey,
    ids: new Set(),
  });
  const selectedIds: ReadonlySet<string> =
    selection.key === pageKey ? selection.ids : EMPTY_SELECTION;
  const setSelectedIds = (ids: Set<string>) => setSelection({ key: pageKey, ids });

  const allSelected = rows.length > 0 && rows.every((r) => selectedIds.has(r.id));
  const someSelected = selectedIds.size > 0 && !allSelected;

  const toggleRow = (id: string, on: boolean) => {
    const next = new Set<string>(selectedIds);
    if (on) next.add(id);
    else next.delete(id);
    setSelectedIds(next);
  };

  const dispatchBulkDelete = () => {
    const ids = [...selectedIds];
    startMutation(async () => {
      const res = await deleteCampaignsAction(ids);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSelectedIds(new Set());
      toast.success(`캠페인 ${res.deleted}건을 삭제했습니다.`, {
        description: '삭제된 캠페인 화면에서 복원할 수 있습니다.',
      });
    });
  };

  const changePageSize = (size: PageSize) => {
    remember(size);
    setFilter((params) => params.set('size', String(size)));
  };

  const resetAll = () => setFilter(clearFilterParams);

  const cycleSort = () => {
    const next: CampaignSort =
      filters.sort === 'default'
        ? 'deadline_asc'
        : filters.sort === 'deadline_asc'
          ? 'deadline_desc'
          : 'default';
    setFilter((params) => {
      if (next === 'default') params.delete('sort');
      else params.set('sort', next);
    });
  };

  const dispatchVisibility = (campaignId: string, next: boolean) => {
    startMutation(async () => {
      const result = await toggleCampaignVisibilityAction(campaignId, next);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(next ? '캠페인을 공개했습니다.' : '캠페인을 비공개로 전환했습니다.');
    });
  };

  const dispatchReview = (campaignId: string, decision: 'approve' | 'reject') => {
    startMutation(async () => {
      const result =
        decision === 'approve'
          ? await approveCampaignAction(campaignId)
          : await rejectCampaignAction(campaignId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (decision === 'approve') {
        toast.success('캠페인을 승인했습니다.', {
          description: '입점사와 인플루언서에게 알림이 발송됩니다.',
        });
      } else {
        toast.info('캠페인을 거절했습니다.', {
          description: '입점사가 수정 후 재제출할 수 있습니다.',
        });
      }
    });
  };

  // 목록 케밥 메뉴의 「마감」 — 수정 화면의 [캠페인 마감]과 같은 액션을 쓴다. 확인
  // 다이얼로그를 드롭다운 안에 두면 메뉴가 닫히면서 같이 언마운트되므로, 대상 캠페인을
  // 여기 들고 목록 바깥에 한 개만 그린다. 열림 여부는 따로 둔다 — 닫을 때 대상까지
  // 비우면 닫힘 애니메이션 동안 문구가 「」로 비어 보인다. 대상은 다음 열기에서 덮어쓴다.
  const [closeTarget, setCloseTarget] = useState<{ id: string; title: string } | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);

  const dispatchClose = (campaignId: string) => {
    startMutation(async () => {
      const result = await closeCampaignAction(campaignId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('캠페인을 마감했습니다.', {
        description: '목록에는 계속 노출되며, 신청만 막힙니다.',
      });
    });
  };

  const busy = navPending || mutating;

  return (
    <section className="space-y-6">
      {/* 헤더·필터는 디자인 기준 폭, 표만 ListTableArea로 뷰포트 폭을 쓴다. */}
      <div className="container mx-auto px-4">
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
                placeholder="캠페인 제목 · 입점사명"
                ariaLabel="캠페인 제목 또는 입점사명 검색"
              />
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

            <FilterRow label="상태">
              <Tabs
                value={filters.status ?? 'all'}
                onValueChange={(v) => setFilter((p) => setEnumParam(p, 'status', v))}
              >
                <TabsList wrap>
                  <TabsTrigger value="all">전체</TabsTrigger>
                  {CAMPAIGN_STATUSES.map((s) => (
                    <TabsTrigger key={s} value={s}>
                      {CAMPAIGN_STATUS_LABEL[s]}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </FilterRow>

            <div className="flex justify-between pt-1">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <FilterRow label="상시모집만 보기">
                  <Switch
                    checked={Boolean(filters.alwaysOpenOnly)}
                    onCheckedChange={(on) =>
                      setFilter((params) => {
                        if (on) params.set('alwaysOpen', '1');
                        else params.delete('alwaysOpen');
                      })
                    }
                  />
                </FilterRow>

                {/* 상태 필터와 직교하는 축이다 — 종료일 경과는 DB status를 바꾸지 않는
                    파생 마감이라 ?status=closed로는 안 걸린다. 「모집 중」과 함께 켜면
                    수동 마감으로 정리할 캠페인 목록이 그대로 나온다. */}
                <FilterRow label="기간 만료만 보기">
                  <Switch
                    checked={Boolean(filters.expiredOnly)}
                    onCheckedChange={(on) =>
                      setFilter((params) => {
                        if (on) params.set('expired', '1');
                        else params.delete('expired');
                      })
                    }
                  />
                </FilterRow>
              </div>

              <Button
                asChild
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-foreground"
              >
                <Link href="/admin/campaigns/deleted">
                  <Archive className="h-2 w-2" />
                  <span className="text-xs">삭제된 캠페인 보기</span>
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <ListTableArea>
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="min-w-0 space-y-1.5">
              <CardTitle>캠페인 목록 ({total})</CardTitle>
              <CardDescription>
                {total > 0
                  ? `전체 ${total}건 중 ${rangeStart}–${rangeEnd}번째${
                      totalPages > 1 ? ` (${page}/${totalPages} 페이지)` : ''
                    }`
                  : '조건에 맞는 캠페인이 없습니다.'}
              </CardDescription>
            </div>
            {/* 일괄 작업 바와 페이지당 셀렉트가 같은 h-8이라, 바가 나타나도 셀렉트가
                위아래로 밀리지 않는다. */}
            <div className="flex h-8 shrink-0 items-center gap-2">
              {selectedIds.size > 0 && (
                <BulkDeleteBar
                  count={selectedIds.size}
                  pending={busy}
                  onClear={() => setSelectedIds(new Set())}
                  onDelete={dispatchBulkDelete}
                />
              )}
              <PageSizeSelect value={pageSize} onChange={changePageSize} />
            </div>
          </CardHeader>
          <CardContent>
            {total === 0 ? (
              <div className="text-muted-foreground py-12 text-center">
                {filters.q
                  ? `"${filters.q}" 검색 결과가 없습니다.`
                  : '조건에 맞는 캠페인이 없습니다.'}
              </div>
            ) : (
              <Table className="min-w-[1384px] table-fixed">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-[44px]">
                      <Checkbox
                        checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                        onCheckedChange={(on) =>
                          setSelectedIds(on === true ? new Set(rows.map((r) => r.id)) : new Set())
                        }
                        aria-label="이 페이지 전체 선택"
                      />
                    </TableHead>
                    <TableHead className="w-[90px]">캠페인 타입</TableHead>
                    <TableHead className="w-[90px]">지역</TableHead>
                    <TableHead className="w-[240px]">캠페인 제목</TableHead>
                    <TableHead className="w-[110px]">테마</TableHead>
                    <TableHead className="w-[90px]">상태</TableHead>
                    <TableHead className="w-[70px]">노출</TableHead>
                    <TableHead className="w-[80px]">모집 인원</TableHead>
                    <TableHead className="w-[80px]">지원자</TableHead>
                    <TableHead className="w-[150px]">모집 현황</TableHead>
                    <SortableHead
                      className="w-[120px]"
                      label="마감일"
                      indicator={sortIndicator(filters.sort)}
                      ariaLabel={`마감일 정렬: ${sortLabel(filters.sort)}. 클릭하여 변경`}
                      onToggle={cycleSort}
                    />
                    <TableHead className="sticky right-0 z-20 w-[130px] p-0 text-right">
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
                  {rows.map((c) => (
                    <TableRow
                      key={c.id}
                      className="group/row"
                      data-state={selectedIds.has(c.id) ? 'selected' : undefined}
                    >
                      <TableCell>
                        <Checkbox
                          checked={selectedIds.has(c.id)}
                          onCheckedChange={(on) => toggleRow(c.id, on === true)}
                          aria-label={`${c.title} 선택`}
                        />
                      </TableCell>
                      <TableCell>
                        {/* 기자단은 종류까지 한 뱃지에 — `기자단, 상단` / `기자단, 일반`.
                            줄바꿈되면 두 뱃지처럼 보여 whitespace-nowrap을 건다. */}
                        <Badge variant="outline" className="whitespace-nowrap">
                          {campaignTypeAdminLabel(c.campaignType, c.paidArticleKind)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{CITY_LABEL[c.city]}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="truncate font-medium">{c.title}</div>
                        <div className="text-muted-foreground mt-0.5 truncate text-xs">
                          {c.brandName ?? '내부 진행'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{THEME_LABEL[c.theme]}</Badge>
                      </TableCell>
                      <TableCell>
                        {/* DB 상태(권위)와 파생 마감(공개 화면의 실제 결과)을 **둘 다**
                            보여준다. 하나로 뭉치면 "왜 마감인데 모집 중이지?"가 미궁이
                            된다 — 상태 뱃지 옆에 덧대는 ReturnOverdueBadge와 같은 규약. */}
                        <Badge variant={STATUS_BADGE_VARIANT[c.status]}>
                          {CAMPAIGN_STATUS_LABEL[c.status]}
                        </Badge>
                        {c.status === 'active' && campaignClosureReason(c, today) !== null && (
                          <Badge variant="outline" className="mt-1 block w-fit">
                            {campaignClosureReason(c, today) === 'no_dates'
                              ? '예약 가능일 없음'
                              : '기간 만료'}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {c.status === 'active' || c.status === 'closed' ? (
                          <Switch
                            checked={c.isVisible}
                            disabled={busy}
                            onCheckedChange={(v) => dispatchVisibility(c.id, v)}
                            aria-label={
                              c.isVisible ? '공개 중 — 클릭하여 비공개' : '비공개 — 클릭하여 공개'
                            }
                          />
                        ) : (
                          <span className="text-muted-foreground text-sm">—</span>
                        )}
                      </TableCell>
                      <TableCell>{c.totalSpots}명</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Users className="text-muted-foreground h-4 w-4" />
                          <span>{c.applicantCount}명</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="bg-secondary h-2 w-24 overflow-hidden rounded-full">
                            <div
                              className="bg-primary h-full"
                              style={{
                                width: `${
                                  c.totalSpots > 0
                                    ? Math.min(100, (c.selectedCount / c.totalSpots) * 100)
                                    : 0
                                }%`,
                              }}
                            />
                          </div>
                          <span className="text-muted-foreground text-sm">
                            {c.selectedCount}/{c.totalSpots}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>{c.isAlwaysOpen ? '상시모집' : c.applicationEndAt}</TableCell>
                      <TableCell className="sticky right-0 z-10 p-0 text-right">
                        <StickyColumnSurface />
                        <ActionsCell
                          campaign={c}
                          pending={busy}
                          onReview={(decision) => dispatchReview(c.id, decision)}
                          onClose={() => {
                            setCloseTarget({ id: c.id, title: c.title });
                            setCloseOpen(true);
                          }}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}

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

      <AlertDialog open={closeOpen} onOpenChange={setCloseOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이 캠페인을 마감하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              「{closeTarget?.title}」의 모집이 즉시 중단됩니다.
              <br />
              목록에서 사라지지는 않으며, 언제든 모집을 재개할 수 있습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (closeTarget) dispatchClose(closeTarget.id);
              }}
            >
              마감하기
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

// 선택된 행이 있을 때만 목록 카드 헤더에 뜨는 일괄 작업 바. 삭제는 되돌릴 수
// 있는 소프트 삭제지만 여러 건을 한 번에 지우므로 확인 다이얼로그를 거친다.
function BulkDeleteBar({
  count,
  pending,
  onClear,
  onDelete,
}: {
  count: number;
  pending: boolean;
  onClear: () => void;
  onDelete: () => void;
}) {
  return (
    // 높이는 h-8 — 옆의 페이지당 셀렉트와 같아서 바가 나타나도 셀렉트가 세로로
    // 움찔거리지 않는다. 건수는 tabular-nums + 최소폭이라 1건→10건처럼 자릿수가
    // 늘어도 옆 버튼이 밀리지 않는다.
    <div className="flex h-8 items-center gap-2">
      <span className="min-w-[4.5rem] text-sm font-medium whitespace-nowrap tabular-nums">
        {count}건 선택
      </span>
      <Button variant="outline" size="sm" className="h-7" onClick={onClear} disabled={pending}>
        선택 해제
      </Button>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" size="sm" className="h-7" disabled={pending}>
            <Trash2 className="h-4 w-4" />
            삭제
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>선택한 캠페인 {count}건을 삭제하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              삭제하면 공개 화면과 목록에서 모두 사라집니다. 신청 내역은 그대로 보관되며,
              &lsquo;삭제된 캠페인&rsquo; 화면에서 언제든 복원할 수 있습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>삭제</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function sortLabel(mode: CampaignSort): string {
  if (mode === 'deadline_asc') return '마감일 빠른순';
  if (mode === 'deadline_desc') return '마감일 늦은순';
  return '생성일순';
}

// 'default'는 생성일순 — 마감일 칼럼 기준으로는 정렬돼 있지 않다.
function sortIndicator(mode: CampaignSort): SortIndicator {
  if (mode === 'deadline_asc') return 'asc';
  if (mode === 'deadline_desc') return 'desc';
  return 'none';
}

function ActionsCell({
  campaign,
  pending,
  onReview,
  onClose,
}: {
  campaign: AdminCampaignListRow;
  pending: boolean;
  onReview: (decision: 'approve' | 'reject') => void;
  onClose: () => void;
}) {
  if (campaign.status === 'pending_review') {
    return (
      <ActionsBox>
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() => onReview('reject')}
          className="mr-2 hover:bg-red-200"
        >
          <XCircle className="h-4 w-4" />
          거절
        </Button>
        <Button
          size="sm"
          disabled={pending}
          onClick={() => onReview('approve')}
          className="hover:text-green-400"
        >
          <CheckCircle className="h-4 w-4" />
          승인
        </Button>
      </ActionsBox>
    );
  }

  // 지원내역은 가장 자주 쓰는 조회 동선이라 노출된 버튼으로 유지하고, 편집
  // 계열(수정/복제/마감)은 케밥 메뉴로 묶어 테이블을 깔끔하게 둔다. 삭제는 파괴적
  // 액션이라 수정 페이지 하단에만 둔다. 마감은 DB 상태가 모집 중(active)일 때만
  // 보인다 — 종료일이 지나 파생 마감(「기간 만료」)인 캠페인도 DB상 active라 여기서
  // 정리할 수 있다. 모집 재개는 기간을 같이 봐야 해서 수정 화면에만 둔다.
  return (
    <ActionsBox>
      <Button asChild variant="ghost" size="sm">
        <Link href={`/admin/applicants/${campaign.id}?from=campaigns`}>
          <Clipboard className="h-4 w-4" />
          지원내역
        </Link>
      </Button>
      {/* modal={false}: 「마감」 항목에서 확인 창을 바로 열 때 메뉴의 포인터 잠금이 창에
          남아 클릭이 막히는 Radix 이슈를 피한다(InquiryReplyTemplateMenu와 같은 처리). */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8">
            <MoreHorizontal className="h-4 w-4" />
            <span className="sr-only">더보기</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/admin/campaigns/${campaign.id}/edit`}>
              <Pencil className="mr-2 h-4 w-4" />
              수정
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/admin/campaigns/new?from=${campaign.id}`}>
              <Copy className="mr-2 h-4 w-4" />
              복제
            </Link>
          </DropdownMenuItem>
          {campaign.status === 'active' && (
            <DropdownMenuItem disabled={pending} onSelect={onClose}>
              <Ban className="mr-2 h-4 w-4" />
              마감
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </ActionsBox>
  );
}
