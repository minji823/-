'use client';

import { CheckCircle2, Clock, Link2, MessageCircle, RotateCcw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { AdminInquiryTabs } from '@/components/AdminInquiryTabs';
import {
  ActionsBox,
  ListTableArea,
  PageNav,
  PageSizeSelect,
  SortableHead,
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
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/components/ui/utils';
import {
  deleteInquiriesAction,
  deleteInquiryAction,
  restoreInquiryAction,
} from '@/lib/actions/inquiries';
import type { PageSize } from '@/lib/admin-list-params';
import { INQUIRY_CATEGORY_LABEL, INQUIRY_RESOLUTION_LABEL } from '@/lib/domain';
import {
  defaultInquirySort,
  inquirySortLabel,
  nextInquirySort,
  type AdminInquiryFilters,
  type AdminInquiryListResult,
  type AdminInquiryListRow,
} from '@/lib/queries/admin-inquiries';

const PAGE_SIZE_STORAGE_KEY = 'campaignhub.admin.inquiries.pageSize';

export function AdminInquiriesView({
  result,
  filters,
}: {
  result: AdminInquiryListResult;
  filters: AdminInquiryFilters;
}) {
  const { rows, total, page, pageSize, totalPages } = result;
  const { pending: navPending, setFilter, setPage, hrefForPage } = useListNavigation();
  const [mutating, startMutation] = useTransition();
  const busy = navPending || mutating;

  const { stored, remember } = usePageSizePreference(PAGE_SIZE_STORAGE_KEY);
  useStoredPageSizeSync(stored, setFilter);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const isDeletedTab = filters.tab === 'deleted';

  const toggleRow = (id: string, on: boolean) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const allSelected = rows.length > 0 && rows.every((r) => selectedIds.has(r.id));
  const someSelected = rows.some((r) => selectedIds.has(r.id));

  const toggleSort = () => {
    const next = nextInquirySort(filters.sort);
    setFilter((params) => {
      if (next === defaultInquirySort(filters.tab)) params.delete('sort');
      else params.set('sort', next);
    });
  };

  const changePageSize = (size: PageSize) => {
    remember(size);
    setFilter((params) => params.set('size', String(size)));
  };

  const dispatchBulkDelete = () => {
    const ids = [...selectedIds];
    startMutation(async () => {
      const res = await deleteInquiriesAction(ids);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setSelectedIds(new Set());
      toast.success(`문의 ${res.deleted}건을 삭제했습니다.`, {
        description: '‘삭제됨’ 탭에서 복구할 수 있습니다.',
      });
    });
  };

  const dispatchDelete = (id: string) => {
    startMutation(async () => {
      const res = await deleteInquiryAction({ id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success('문의를 삭제했습니다.', { description: '‘삭제됨’ 탭에서 복구할 수 있습니다.' });
    });
  };

  const dispatchRestore = (id: string) => {
    startMutation(async () => {
      const res = await restoreInquiryAction({ id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success('문의를 복구했습니다.');
    });
  };

  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  return (
    <section>
      <ListTableArea>
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="min-w-0 space-y-1.5">
              {/* 상태 탭은 이 목록을 거르는 필터라 카드 제목 자리에 둔다. 탭이
                  어느 구획인지와 건수를 말하므로 「문의 목록」 같은 제목을 따로
                  두지 않는다 — 같은 숫자를 겹쳐 쌓으면 어느 게 기준인지 헷갈린다. */}
              <AdminInquiryTabs tab={filters.tab} counts={result.counts} />
              {/* 0건일 때는 비워 둔다 — 표 자리의 빈 상태가 이미 같은 말을 한다. */}
              {total > 0 && (
                <CardDescription className="pl-2 text-sm">
                  {`전체 ${total}건 중 ${rangeStart}–${rangeEnd}번째${
                    totalPages > 1 ? ` (${page}/${totalPages} 페이지)` : ''
                  }`}
                </CardDescription>
              )}
              {isDeletedTab && (
                <p className="text-muted-foreground pl-2 text-xs">
                  삭제는 이 관리 화면에서만 숨기는 처리입니다. 작성자 화면에는 문의가 그대로 남아
                  있으니, 사용자에게도 닫힌 것으로 보여야 하면 상세에서 완료처리를 하세요.
                </p>
              )}
            </div>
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
                해당하는 문의가 없습니다.
              </div>
            ) : (
              <Table className="min-w-[1090px] table-fixed">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    {!isDeletedTab && (
                      <TableHead className="w-[44px]">
                        <Checkbox
                          checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                          onCheckedChange={(on) =>
                            setSelectedIds(on === true ? new Set(rows.map((r) => r.id)) : new Set())
                          }
                          aria-label="이 페이지 전체 선택"
                        />
                      </TableHead>
                    )}
                    {/* 완료처리 사유(‘별도 채널로 답변 완료’)가 배지 아래 보조
                        행으로 들어가므로 다른 상태 칼럼보다 폭이 필요하다. */}
                    <TableHead className="w-[150px]">상태</TableHead>
                    <TableHead className="w-[130px]">분류</TableHead>
                    <TableHead>제목</TableHead>
                    <TableHead className="w-[200px]">작성자</TableHead>
                    <SortableHead
                      className="w-[110px]"
                      label="접수일"
                      indicator={sortIndicator(filters.sort)}
                      ariaLabel={`접수일 정렬: ${inquirySortLabel(filters.sort)}. 클릭하여 변경`}
                      onToggle={toggleSort}
                    />
                    <TableHead className="w-[110px]">
                      {isDeletedTab ? '삭제일' : '처리일'}
                    </TableHead>
                    <TableHead className="w-[190px] text-right">관리</TableHead>
                  </TableRow>
                </TableHeader>
                {/* 네비게이션 중에는 본문만 흐리게 — 페이지 전체를 비우면 탭
                    클릭마다 화면이 깜빡인다. */}
                <TableBody
                  aria-busy={navPending}
                  className={cn(navPending && 'pointer-events-none opacity-60')}
                >
                  {rows.map((row) => (
                    <TableRow
                      key={row.id}
                      data-state={selectedIds.has(row.id) ? 'selected' : undefined}
                    >
                      {!isDeletedTab && (
                        <TableCell>
                          <Checkbox
                            checked={selectedIds.has(row.id)}
                            onCheckedChange={(on) => toggleRow(row.id, on === true)}
                            aria-label={`${row.title} 선택`}
                          />
                        </TableCell>
                      )}
                      {/* 셀에서 한 번 더 자른다 — 배지는 w-fit·nowrap이라
                          내용이 길면 table-fixed 칼럼 폭을 넘어 옆 칼럼 위로
                          그려진다. */}
                      <TableCell className="overflow-hidden">
                        <InquiryStatusBadge row={row} />
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{INQUIRY_CATEGORY_LABEL[row.category]}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          {/* 지원내역이 연결된 문의 — 일정·취소처럼 시간이 걸린
                              건이라 목록에서 먼저 눈에 띄어야 한다. */}
                          {row.linked && (
                            <Link2
                              className="text-muted-foreground h-3.5 w-3.5 shrink-0"
                              aria-label="지원내역 연결됨"
                            />
                          )}
                          <span className="truncate font-medium">{row.title}</span>
                        </div>
                        <div className="text-muted-foreground line-clamp-1 text-xs">
                          {row.bodyPreview}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="truncate text-sm">{row.authorName}</div>
                        <div className="text-muted-foreground truncate text-xs">
                          {row.authorEmail}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {row.createdAt.slice(0, 10)}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {(isDeletedTab ? row.deletedAt : row.repliedAt)?.slice(0, 10) ?? '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <ActionsBox>
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/admin/inquiries/${row.id}`}>
                              <MessageCircle className="mr-1 h-4 w-4" />
                              {row.repliedAt ? '상세 보기' : '답변 작성'}
                            </Link>
                          </Button>
                          {isDeletedTab ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => dispatchRestore(row.id)}
                            >
                              <RotateCcw className="mr-1 h-4 w-4" />
                              복구
                            </Button>
                          ) : (
                            <RowDeleteButton
                              row={row}
                              pending={busy}
                              onDelete={() => dispatchDelete(row.id)}
                            />
                          )}
                        </ActionsBox>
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
    </section>
  );
}

// 접수일은 항상 정렬 기준이다(정렬 가능한 칼럼이 이것뿐) — 'none'이 될 일이 없다.
function sortIndicator(sort: AdminInquiryFilters['sort']): SortIndicator {
  return sort === 'created_asc' ? 'asc' : 'desc';
}

// 실답변과 완료처리를 목록에서 구분한다. 둘 다 사용자에게는 "답변 완료"지만,
// 운영자에게는 "실제로 답변한 건"과 "중복이라 닫은 건"이 전혀 다른 이력이다.
function InquiryStatusBadge({ row }: { row: AdminInquiryListRow }) {
  if (!row.repliedAt) {
    return (
      <Badge variant="secondary">
        <Clock className="mr-1 h-3 w-3" />
        답변 대기
      </Badge>
    );
  }
  if (row.resolution) {
    // 사유까지 배지 한 줄에 넣으면 ‘별도 채널로 답변 완료’ 같은 긴 라벨이 상태
    // 칼럼을 넘어 분류 칼럼을 덮는다. 배지는 상태만 말하고, 사유는 제목·작성자
    // 칼럼과 같은 2행 구조의 보조 행으로 내린다.
    const label = INQUIRY_RESOLUTION_LABEL[row.resolution];
    return (
      <div className="space-y-0.5">
        <Badge variant="outline">완료처리</Badge>
        <div className="text-muted-foreground truncate px-2 text-[10px]" title={label}>
          {label}
        </div>
      </div>
    );
  }
  return (
    <Badge variant="default">
      <CheckCircle2 className="mr-1 h-3 w-3" />
      답변 완료
    </Badge>
  );
}

// 행별 삭제. 아직 닫히지 않은 문의는 삭제해도 **작성자 화면에는 답변 대기로
// 남는다** — 두 동작이 독립이기 때문이다. 그 사실을 여기서 알려주지 않으면
// 운영자는 사용자 쪽에서도 정리된 줄 알고 넘어간다.
function RowDeleteButton({
  row,
  pending,
  onDelete,
}: {
  row: AdminInquiryListRow;
  pending: boolean;
  onDelete: () => void;
}) {
  const unanswered = !row.repliedAt;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" disabled={pending} aria-label={`${row.title} 삭제`}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>이 문의를 삭제하시겠습니까?</AlertDialogTitle>
          <AlertDialogDescription>
            {unanswered
              ? '삭제하면 이 관리 화면에서만 사라집니다. 아직 답변 대기 상태이므로 작성자 화면에는 계속 답변 대기로 남습니다 — 사용자에게도 닫힌 것으로 보여야 하면 먼저 상세에서 완료처리를 하세요.'
              : '삭제하면 이 관리 화면에서만 사라지고, 작성자 화면의 문의와 답변은 그대로 남습니다. ‘삭제됨’ 탭에서 언제든 복구할 수 있습니다.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>취소</AlertDialogCancel>
          <AlertDialogAction onClick={onDelete}>삭제</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// 선택된 행이 있을 때만 목록 카드 헤더에 뜬다. 되돌릴 수 있는 소프트 삭제지만
// 여러 건을 한 번에 지우므로 확인 다이얼로그를 거친다.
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
            <AlertDialogTitle>선택한 문의 {count}건을 삭제하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              삭제하면 이 관리 화면에서만 사라지고, 작성자 화면에는 그대로 남습니다. 답변 대기 건은
              사용자 쪽에서 계속 답변 대기로 보이므로, 필요하면 먼저 완료처리를 하세요.
              &lsquo;삭제됨&rsquo; 탭에서 언제든 복구할 수 있습니다.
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
