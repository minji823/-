'use client';

import { ArrowLeft, ExternalLink, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import {
  isInteractiveClick,
  LIST_TABLE_MIN_HEIGHT,
  ListTableArea,
  SortableHead,
  useListNavigation,
} from '@/components/AdminListControls';
import { AdminStatCard } from '@/components/AdminStatCard';
import { ApplicantDetailDialog, type DetailTab } from '@/components/ApplicantDetailDialog';
import {
  ApplicantIdentityCell,
  ApplicantScheduleCell,
  ApplicantSocials,
  ApplicationStatusCell,
  ReturnContentCell,
  statusFilters,
  TransitionActions,
  useApplicationTransitions,
} from '@/components/ApplicantReviewParts';
import { MannerTemperature } from '@/components/MannerTemperature';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
  applicationFieldConfig,
  CAMPAIGN_STATUS_LABEL,
  campaignTypeAdminLabel,
  CITY_LABEL,
  COMPLETED_STATUSES,
  IN_PROGRESS_STATUSES,
  paysManuscriptFee,
  THEME_LABEL,
  type ApplicantReviewView,
  type ApplicationStatus,
  type Campaign,
} from '@/lib/domain';
import {
  applicationSortLabel,
  DEFAULT_APPLICATION_SORT,
  nextSort,
  sortColumn,
  sortDirection,
  type ApplicationSort,
  type ApplicationSortColumn,
} from '@/lib/queries/application-sort';

// One campaign's applicants. The cross-campaign counterpart is
// AdminApplicationsView; both compose the same row cells and detail dialog from
// ApplicantReviewParts, and differ only in scope and filtering.
export function ApplicantsView({
  campaign,
  views,
  viewerRole,
  backHref,
  backLabel,
  readOnly = false,
  sort,
  today,
}: {
  campaign: Campaign;
  views: ApplicantReviewView[];
  // Drives admin-only affordances (manual manner-score adjustment). Brands
  // see the score but can't edit it.
  viewerRole: 'admin' | 'brand';
  backHref: string;
  backLabel: string;
  // Archive mode for soft-deleted campaigns: every mutation affordance
  // (status transitions, manner-score adjust, return-content review) is hidden
  // so the page becomes a pure read-only record.
  readOnly?: boolean;
  // 정렬은 URL(?sort=)이 정하고 서버가 이미 정렬해 내려준다 — 전체 지원내역과
  // 같은 규약이라 두 화면을 오가도 파라미터의 뜻이 같다.
  sort: ApplicationSort;
  // KST 오늘(YYYY-MM-DD) — 이용일 셀의 D-day 기준.
  today: string;
}) {
  const { setFilter } = useListNavigation();
  const [selectedView, setSelectedView] = useState<ApplicantReviewView | null>(null);
  // 상세를 **어느 탭으로 열지**. 「리턴 확인하기」로 들어온 경우에만 채워지고,
  // 그 밖의 경로(행 클릭·이름 클릭)는 비워 둬 상태에서 파생되는 기본 탭을 쓴다.
  const [detailTab, setDetailTab] = useState<DetailTab | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<'all' | ApplicationStatus>('all');
  // 한 캠페인만 보는 화면이라 흐름이 하나로 정해진다 — 상태 필터·전이 버튼·라벨이
  // 전부 이 값에 걸린다.
  const campaignType = campaign.campaignType;
  // 원고료 지급 여부 — 체험단·PRO도 이 값이 참이면 검수 뒤 지급 완료 단계가 붙는다.
  const paysFee = paysManuscriptFee(campaignType, campaign.paidArticleFee);
  // 이 캠페인 타입에 존재하는 상태만 — 기자단에 `체험 진행 중`, 원고료 없는 체험단에
  // `지급 완료`가 뜨지 않는다.
  const filters = statusFilters(campaignType, paysFee);

  // 이용일 칼럼 라벨은 이 캠페인 타입의 것을 쓴다(`이용 희망일` /
  // `컨텐츠 발행 가능일`) — 헤더와 정렬 문구가 같은 말을 해야 한다.
  const visitDateLabel = applicationFieldConfig(campaignType).visitDateLabel;
  const sortLabel = applicationSortLabel(sort, visitDateLabel);

  // 헤더 클릭 한 번 = 그 칼럼으로 정렬(비활성이었다면) 또는 방향 반전.
  const toggleSort = (column: ApplicationSortColumn) => {
    const next = nextSort(sort, column);
    setFilter((params) => {
      if (next === DEFAULT_APPLICATION_SORT) params.delete('sort');
      else params.set('sort', next);
    });
  };

  const sortIndicatorFor = (column: ApplicationSortColumn) =>
    sortColumn(sort) === column ? sortDirection(sort) : 'none';

  const { pending, dispatchTransition } = useApplicationTransitions();

  const filteredViews =
    statusFilter === 'all' ? views : views.filter((v) => v.application.status === statusFilter);

  const stats = {
    total: views.length,
    pending: views.filter((v) => v.application.status === 'pending').length,
    // 진행 중 — under_review(리턴 검수 중)는 별도 카드로 분리하므로 제외.
    inProgress: views.filter((v) => IN_PROGRESS_STATUSES.includes(v.application.status)).length,
    underReview: views.filter((v) => v.application.status === 'under_review').length,
    // 기자단의 지급 완료도 여기 든다 — 빠지면 어느 카드에도 안 세어진다.
    completed: views.filter((v) => COMPLETED_STATUSES.includes(v.application.status)).length,
    cancelled: views.filter((v) => v.application.status === 'cancelled').length,
  };

  return (
    // 헤더·통계는 디자인 기준 폭(container), 표만 ListTableArea로 뷰포트 폭을 쓴다 —
    // /admin/campaigns · /admin/applications와 같은 틀. 이 표는 min-w-[1230px]이라
    // container(80rem) 안에서는 큰 화면에서도 가로 스크롤이 남는다.
    <div className="space-y-8 py-8">
      <div className="container mx-auto space-y-8 px-4">
        <div>
          <Button asChild variant="ghost" size="sm" className="mb-4">
            <Link href={backHref}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              {backLabel}
            </Link>
          </Button>

          {/* 타이틀 위 캠페인 정보 뱃지 줄 — 이 화면은 캠페인 하나의 지원자만 다루므로
            어느 캠페인을 보고 있는지가 제목만으로는 부족하다(목록·전체 지원내역에서
            같은 뱃지 조합을 보고 넘어온다). 유형은 기자단 종류까지 담는다. */}
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="whitespace-nowrap">
              {campaignTypeAdminLabel(campaign.campaignType, campaign.paidArticleKind)}
            </Badge>
            <Badge variant="outline">{CITY_LABEL[campaign.city]}</Badge>
            <Badge variant="outline">{THEME_LABEL[campaign.theme]}</Badge>
            <Badge variant={campaign.status === 'active' ? 'default' : 'secondary'}>
              {CAMPAIGN_STATUS_LABEL[campaign.status]}
            </Badge>
            {campaign.isAlwaysOpen && <Badge variant="outline">상시모집</Badge>}
            {/* 공개 여부는 status와 직교한다 — 승인됐지만 아직 안 켠 건을
              "모집 중"만 보고 공개된 줄로 읽는 것을 막는다. */}
            {!campaign.isVisible && <Badge variant="secondary">비공개</Badge>}
          </div>

          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2>{campaign.title}</h2>
            {viewerRole === 'admin' && (
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <a
                    href={`/admin/campaigns/${campaign.id}/view`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="mr-1 h-3.5 w-3.5" />
                    캠페인 상세
                  </a>
                </Button>
                {/* 지원자를 보다 "이 캠페인 내용을 고쳐야겠다"가 되는 흐름이 잦아
                  캠페인 목록으로 되돌아가지 않고 바로 들어가는 길을 둔다. 상세와 달리
                  같은 탭으로 가는 이유: 수정은 저장까지 이어지는 작업이고, 폼이 이탈
                  경고·임시저장을 이미 갖고 있다. 삭제된 캠페인은 수정 페이지 자체가
                  404라(getAdminCampaign이 deletedAt을 거른다) 버튼을 감춘다. */}
                {!readOnly && (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/admin/campaigns/${campaign.id}/edit`}>
                      <Pencil className="mr-1 h-3.5 w-3.5" />
                      캠페인 수정
                    </Link>
                  </Button>
                )}
              </div>
            )}
          </div>
          <p className="text-muted-foreground">{campaign.intro}</p>

          {readOnly && (
            <div className="border-muted-foreground/30 bg-muted text-muted-foreground mt-4 rounded-md border px-3 py-2 text-sm">
              삭제된 캠페인입니다. 기록 확인용 읽기 전용 화면으로, 지원자 상태·매너 온도·후기 검수
              등 변경 작업은 비활성화되어 있습니다.
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
          <AdminStatCard label="전체 지원자" value={stats.total} />
          <AdminStatCard label="검토 대기" value={stats.pending} valueClassName="text-yellow-600" />
          <AdminStatCard label="진행 중" value={stats.inProgress} valueClassName="text-blue-600" />
          <AdminStatCard
            label="리턴 검수 중"
            value={stats.underReview}
            valueClassName="text-purple-600"
          />
          <AdminStatCard label="완료" value={stats.completed} valueClassName="text-success" />
          <AdminStatCard label="취소" value={stats.cancelled} valueClassName="text-destructive" />
        </div>
      </div>

      <ListTableArea>
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <CardTitle>지원자 목록</CardTitle>
                <CardDescription>지원자를 선정하고 후기를 관리하세요 · {sortLabel}</CardDescription>
              </div>
              {/* 이 화면은 표 폭(container-table)을 쓰므로 상태가 12개여도 제목 옆
                  한 줄에 들어간다(약 900px / 가용 약 1250px). 통합 지원내역과 달리
                  건수를 붙이지 않아 라벨도 짧다 — 그쪽처럼 두 줄로 못박으면 양쪽 줄
                  오른쪽이 통째로 빈다. 좁은 화면을 위해 `wrap`만 켜 둔다: 들어가면
                  한 줄, 모자라면 그때 접힌다. */}
              <Tabs
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as 'all' | ApplicationStatus)}
              >
                <TabsList wrap>
                  {filters.map((f) => (
                    <TabsTrigger key={f.value} value={f.value}>
                      {f.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          </CardHeader>
          <CardContent>
            {/* 상태 탭으로 행이 줄어도 표 자리는 유지한다 — 문서가 짧아지며
                스크롤이 튀는 것을 막는다(LIST_TABLE_MIN_HEIGHT 참고). */}
            <div className={cn('flex flex-col', LIST_TABLE_MIN_HEIGHT)}>
              {/* table-fixed + per-column widths so column widths stay constant
              regardless of the active status filter (content no longer drives
              sizing). Narrow viewports scroll via the container's overflow-x.

              **min-w는 아래 w-[..]의 합과 같게 유지한다** — 합보다 크면 table-fixed가
              남는 폭을 비율로 나눠 지정한 값이 근사치가 되고, 합보다 작으면 좁은 화면에서
              칼럼이 찌그러져 `2026-09-18 14:00` 같은 값이 잘린다. 하한을 낮게 둘수록
              가로 스크롤이 덜 나므로, 칼럼을 넓혀야 하면 먼저 다른 칼럼에서 덜어낸다.
              지금 합계 1260px — /admin/applications(1140px)와 달리 아직 디자인 기준
              폭(container = 1280px)에 거의 붙어 있어 여유가 없다. 상한은 표 영역
              폭(container-table = 1600px). */}
              <Table className="min-w-[1230px] table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[200px]">지원자</TableHead>
                    <TableHead className="w-[100px]">매너 온도</TableHead>
                    <TableHead className="w-[280px]">소셜미디어 정보</TableHead>
                    {/* 이 화면은 캠페인 하나만 다루므로 헤더를 그 타입에 맞춘다 —
                      기자단이면 `컨텐츠 발행 가능일`. 라벨이 길어 고정 폭(130px)을
                      넘으므로 TableHead 기본 nowrap을 풀어 두 줄로 접히게 한다.
                      폭은 `2026-09-18 14:00`(이용 시간까지 있는 행) 기준이다. */}
                    <SortableHead
                      className="w-[110px] leading-tight whitespace-normal"
                      label={visitDateLabel}
                      indicator={sortIndicatorFor('visit')}
                      ariaLabel={`${visitDateLabel} 정렬: ${sortLabel}. 클릭하여 변경`}
                      onToggle={() => toggleSort('visit')}
                    />
                    {/* 전체 지원내역과 같은 자리·같은 폭 — 두 화면을 오갈 때 눈이
                      같은 위치에서 같은 값을 찾는다. */}
                    <SortableHead
                      className="w-[90px]"
                      label="신청일"
                      indicator={sortIndicatorFor('applied')}
                      ariaLabel={`신청일 정렬: ${sortLabel}. 클릭하여 변경`}
                      onToggle={() => toggleSort('applied')}
                    />
                    {/* 전체 지원내역과 같은 자리·같은 폭·같은 정렬 축. */}
                    <SortableHead
                      className="w-[130px]"
                      label="리턴 제출"
                      indicator={sortIndicatorFor('due')}
                      ariaLabel={`리턴 마감일 정렬: ${sortLabel}. 클릭하여 변경`}
                      onToggle={() => toggleSort('due')}
                    />
                    <TableHead className="w-[100px]">상태</TableHead>
                    <TableHead className="w-[220px] text-right">작업</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredViews.map((view) => {
                    const { application, influencer, mannerScore, returnContent, blacklist } = view;
                    const openDetail = () => {
                      setDetailTab(undefined);
                      setSelectedView(view);
                    };
                    // 인자를 받지 않는 **별도 함수**로 둔다 — openDetail에 탭을 옵셔널
                    // 인자로 붙이면 onClick={openDetail} 자리에서 클릭 이벤트가 그 인자로
                    // 들어가 엉뚱한 탭이 선택된다.
                    const openReturnTab = () => {
                      setDetailTab('return');
                      setSelectedView(view);
                    };
                    return (
                      <TableRow
                        key={application.id}
                        // 행 아무 데나 클릭하면 상세. 셀 안의 링크·버튼(소셜 바로가기,
                        // 리턴 확인하기, 상태 전이)은 각자의 동작을 그대로 유지한다.
                        className="cursor-pointer"
                        onClick={(e) => {
                          if (!isInteractiveClick(e)) openDetail();
                        }}
                      >
                        <TableCell>
                          <ApplicantIdentityCell
                            name={influencer.name}
                            email={influencer.email}
                            socials={influencer.verifiedSocials}
                            blacklisted={Boolean(blacklist)}
                            rejoin={Boolean(view.priorParticipations?.length)}
                            onOpenDetail={openDetail}
                          />
                        </TableCell>
                        <TableCell>
                          <MannerTemperature score={mannerScore} compact />
                        </TableCell>
                        {/* 소셜 정보는 여러 줄이 될 수 있으므로 셀의 기본 nowrap을 풀고 상단 정렬. */}
                        <TableCell className="align-top whitespace-normal">
                          <ApplicantSocials socials={influencer.verifiedSocials} />
                        </TableCell>
                        <TableCell>
                          <ApplicantScheduleCell
                            visitDate={application.visitDate}
                            applicantTime={application.applicantTime}
                            numAdults={application.numAdults}
                            numChildren={application.numChildren}
                            campaignType={view.campaignType}
                            today={today}
                          />
                        </TableCell>
                        {/* appliedAt은 ISO instant라 날짜만 남긴다(전체 지원내역 DTO와 같은 형태). */}
                        <TableCell className="text-muted-foreground text-sm">
                          {application.appliedAt.slice(0, 10)}
                        </TableCell>
                        <TableCell>
                          <ReturnContentCell
                            status={application.status}
                            returnContent={returnContent}
                            contentDueAt={application.contentDueAt}
                            today={today}
                            onOpenReturn={openReturnTab}
                          />
                        </TableCell>
                        <TableCell>
                          <ApplicationStatusCell
                            status={application.status}
                            campaignType={campaignType}
                            paysFee={paysFee}
                            confirmedByAdmin={Boolean(application.confirmedByAdmin)}
                            confirmationReviewStatus={application.confirmationReviewStatus}
                            contentDueAt={application.contentDueAt}
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {!readOnly && (
                              <TransitionActions
                                status={application.status}
                                campaignType={campaignType}
                                paysFee={paysFee}
                                pending={pending}
                                onTransition={(to) =>
                                  dispatchTransition(
                                    application.id,
                                    application.status,
                                    to,
                                    campaignType,
                                    paysFee,
                                  )
                                }
                              />
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              {filteredViews.length === 0 && (
                <div className="text-muted-foreground flex flex-1 items-center justify-center text-center">
                  지원자가 없습니다.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </ListTableArea>

      {selectedView && (
        <ApplicantDetailDialog
          view={selectedView}
          pending={pending}
          viewerRole={viewerRole}
          readOnly={readOnly}
          initialTab={detailTab}
          onClose={() => setSelectedView(null)}
          onTransition={(to) => {
            dispatchTransition(
              selectedView.application.id,
              selectedView.application.status,
              to,
              campaignType,
              paysFee,
            );
            setSelectedView(null);
          }}
          onReviewed={() => setSelectedView(null)}
        />
      )}
    </div>
  );
}
