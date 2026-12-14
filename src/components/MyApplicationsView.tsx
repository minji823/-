'use client';

import { Inbox, Info, RotateCcw } from 'lucide-react';
import { useLocale } from 'next-intl';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import {
  ApplicationChangeDialogs,
  SelfServiceButtons,
  type ChangeDialogState,
} from '@/components/ApplicationChangeDialogs';
import {
  ApplicationProgressBadge,
  ApplicationProgressNotice,
} from '@/components/ApplicationProgressNotice';
import {
  ApplicationStatusBadge,
  ConfirmationResubmitBadge,
  ReturnOverdueBadge,
} from '@/components/ApplicationStatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  APPLICATION_LEAD_DAYS,
  APPLICATION_STATUS_LABEL,
  applicationFieldConfig,
  bucketForApplicationStatus,
  CAMPAIGN_TYPE_LABEL,
  CAMPAIGN_TYPES,
  CITY_LABEL,
  closedReason,
  confirmDeadlineNotice,
  formatKstDateTime,
  formatKstDueDate,
  isPaidArticle,
  paysManuscriptFee,
  returnDaysLeft,
  SCHEDULE_CHANGE_LIMIT,
  SELECTION_RESULT_NOTICE,
  SELF_SERVICE_CUTOFF_DAYS,
  statusesInBucket,
  THEME_LABEL,
  type ApplicationStatus,
  type CampaignType,
  type MyApplicationBucket,
  type PublicApplicationView,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { setQueryParams } from '@/lib/url-query';

const TAB_LABELS: Record<MyApplicationBucket, string> = {
  applied: '신청한 캠페인',
  selected: '선정된 캠페인',
  completed: '완료한 캠페인',
  closed: '취소/미선정',
};

// 좁은 화면에서는 탭이 4등분(w-full)으로 좁아져 긴 라벨이 안 들어가므로
// 모바일은 짧은 라벨, lg+에서 긴 라벨을 쓴다.
const TAB_SHORT: Record<MyApplicationBucket, string> = {
  applied: '신청',
  selected: '선정',
  completed: '완료',
  closed: '취소',
};

// 보조 필터 pill — 주 탭(위 4탭)보다 한 단계 작게 둔다. 두 줄(타입·상태)의 모든
// pill이 같은 너비로 보이도록 가장 긴 라벨(`체험 진행 중` / `리턴 검수 중` —
// 한글 5자 + 공백 2, text-xs에서 약 82px)이 들어가는 값을 최소 폭으로 준다.
// TabsList가 w-fit이라 flex-1로는 균등 분배가 안 되고, 라벨 길이가 줄마다 달라
// grid-cols로도 두 줄을 맞출 수 없다.
const FILTER_PILL = 'sm:min-w-18 px-2 py-0.5 text-xs';

const TAB_EMPTY_TEXT: Record<MyApplicationBucket, string> = {
  applied: '아직 신청한 캠페인이 없습니다.',
  selected: '선정된 캠페인이 없습니다.',
  completed: '완료한 캠페인이 없습니다.',
  closed: '취소하거나 선정되지 않은 캠페인이 없습니다.',
};

export function MyApplicationsView({
  profileName,
  profilePhone,
  applications,
  initialTab = 'applied',
  initialType = 'all',
  initialStatus = 'all',
}: {
  profileName: string;
  // 수정 창의 연락처 초기값. Profile이 연락처의 SSOT라 서버에서 받아 내린다.
  profilePhone: string;
  applications: PublicApplicationView[];
  // ?tab= 에서 서버가 읽어 넘긴 초기 탭. 신청 상세로 들어갔다 뒤로가기해도 보던
  // 탭이 그대로 복원되도록, 탭을 바꿀 때마다 같은 키로 URL에 되써넣는다.
  initialTab?: MyApplicationBucket;
  // ?type= / ?status= — 탭과 같은 규약(기본값은 URL에 남기지 않음).
  initialType?: CampaignType | 'all';
  initialStatus?: ApplicationStatus | 'all';
}) {
  const [tab, setTab] = useState<MyApplicationBucket>(initialTab);
  // 2026-08-10 회의: 캠페인 현황 탭 > 캠페인 타입 필터 > 캠페인 상태 필터.
  const [type, setType] = useState<CampaignType | 'all'>(initialType);
  const [status, setStatus] = useState<ApplicationStatus | 'all'>(initialStatus);
  const [dialog, setDialog] = useState<ChangeDialogState | null>(null);
  // 추가 질문 라벨·선택지 해석 기준 — 신청 폼과 같은 활성 로케일.
  const locale = useLocale() as Locale;

  // 탭 카운트는 타입 필터까지만 반영한다 — 상태 필터는 한 탭 안을 좁히는 것이라
  // 그걸 세면 다른 탭 숫자가 0으로 보인다.
  const byType =
    type === 'all' ? applications : applications.filter((v) => v.campaign.campaignType === type);

  const grouped: Record<MyApplicationBucket, PublicApplicationView[]> = {
    applied: [],
    selected: [],
    completed: [],
    closed: [],
  };
  for (const view of byType) {
    grouped[bucketForApplicationStatus(view.application.status)].push(view);
  }

  // 선택한 탭에 실제로 존재하는 상태만 필터에 올린다 — pending 하나뿐인 탭에
  // 10개짜리 목록을 띄우면 고를 게 없는 칩만 늘어난다.
  const statusOptions = statusesInBucket(tab);
  const showStatusFilter = statusOptions.length > 1;
  // 탭을 옮기면 이전 탭의 상태 값은 이 탭에 존재하지 않으므로 무시한다.
  const activeStatus = statusOptions.includes(status as ApplicationStatus) ? status : 'all';

  const current =
    activeStatus === 'all'
      ? grouped[tab]
      : grouped[tab].filter((v) => v.application.status === activeStatus);

  const hasActiveFilter = type !== 'all' || activeStatus !== 'all';

  const resetFilters = () => {
    setType('all');
    setStatus('all');
    setQueryParams({ type: null, status: null });
  };

  const onTypeChange = (next: CampaignType | 'all') => {
    setType(next);
    setQueryParams({ type: next === 'all' ? null : next });
  };

  const onStatusChange = (next: ApplicationStatus | 'all') => {
    setStatus(next);
    setQueryParams({ status: next === 'all' ? null : next });
  };

  return (
    // 화면 세로 간격도 gap 하나로 — 안내 배너처럼 조건부로 나타나는 요소가
    // 있어서, 요소마다 mb를 붙이면 그게 사라질 때 간격이 무너진다.
    <div className="container mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-6 pb-8">
      <div className="flex flex-col gap-2">
        <h2>{profileName}님의 신청 현황</h2>
        <p className="text-muted-foreground">지원한 캠페인의 진행 상태를 확인하세요.</p>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          const next = v as MyApplicationBucket;
          setTab(next);
          // 탭을 옮기면 이전 탭에만 있던 상태 값은 의미가 없어 함께 비운다.
          setStatus('all');
          // 기본 탭·기본 필터는 URL에 남기지 않는다(/me?tab=applied 대신 /me).
          setQueryParams({ tab: next === 'applied' ? null : next, status: null });
        }}
      >
        <TabsList className="grid w-full grid-cols-4">
          {(Object.keys(TAB_LABELS) as MyApplicationBucket[]).map((bucket) => (
            <TabsTrigger key={bucket} value={bucket}>
              <span className="lg:hidden">{TAB_SHORT[bucket]}</span>
              <span className="hidden lg:inline">{TAB_LABELS[bucket]}</span>
              <span className="ml-1">({grouped[bucket].length})</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {/* 탭 아래 보조 필터 (2026-08-10 회의). 위 4탭과 **같은 Tabs 프리미티브**를 쓴다 —
          TabsList가 이미 pill 컨테이너(bg-muted rounded-full)라 별도 칩을 만들 이유가
          없고, 만들면 이 화면에만 있는 조형이 하나 늘어난다. 주 탭과 구분되는 지점은
          w-full 그리드가 아니라 내용 폭(TabsList 기본 w-fit)이라는 것뿐이다.
          라벨을 따로 달지 않는다 — 각 묶음이 `전체`로 시작해 독립 필터임이 드러나고,
          값(체험단·기자단 / 선정됨·리턴 대기)만으로 무슨 축인지 읽힌다. CampaignBrowser의
          공개 필터도 같은 이유로 라벨을 sr-only로만 둔다.
          서버를 다시 부르지 않고 이미 받은 목록을 좁힌다 — /me는 전체 이력을 한 번에
          들고 있고, router.replace로 서버 컴포넌트를 재실행시키지 않는 것이 이 화면의
          규약이다(url-query.ts). */}
      <div className="flex justify-between">
        <div className="flex flex-col items-start gap-2">
          <Tabs value={type} onValueChange={(v) => onTypeChange(v as CampaignType | 'all')}>
            {/* 기본 TabsList는 h-9 고정이라 줄바꿈되면 잘린다 — 감싸는 순간 h-auto.
                flex-none도 함께 푼다: 기본 트리거의 flex-1이 마지막 줄의 남는 공간을
                그 줄 항목들끼리 나눠 갖게 해, 좁은 화면에서 아랫줄 탭만 넓어진다.
                (어드민 필터 바는 같은 문제를 TabsList의 `wrap`으로 푼다 — 여기는 더
                작은 전용 알약이라 그쪽 크기·모서리까지 따라가지 않는다.) */}
            <TabsList className="flex h-auto flex-wrap gap-0.5 p-0.5 [&>[data-slot=tabs-trigger]]:flex-none">
              <TabsTrigger value="all" className={FILTER_PILL}>
                전체
              </TabsTrigger>
              {CAMPAIGN_TYPES.map((t) => (
                <TabsTrigger key={t} value={t} className={FILTER_PILL}>
                  {CAMPAIGN_TYPE_LABEL[t]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {showStatusFilter && (
            <Tabs
              value={activeStatus}
              onValueChange={(v) => onStatusChange(v as ApplicationStatus | 'all')}
            >
              <TabsList className="flex h-auto flex-wrap gap-0.5 p-0.5 [&>[data-slot=tabs-trigger]]:flex-none">
                <TabsTrigger value="all" className={FILTER_PILL}>
                  전체
                </TabsTrigger>
                {statusOptions.map((s) => (
                  <TabsTrigger key={s} value={s} className={FILTER_PILL}>
                    {APPLICATION_STATUS_LABEL[s]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
        </div>

        {hasActiveFilter && (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground text-xs"
            onClick={resetFilters}
          >
            <RotateCcw className="size-3" />
            초기화
          </Button>
        )}
      </div>

      {/* 신청 탭에는 상태 뱃지가 `검토 대기` 하나뿐이라(applied 버킷 = pending 단일)
          "언제 결과가 나오는지"를 목록에서 알 수 없었다. 같은 문장이 신청 상세에도
          있지만, 여기서 답이 끝나야 상세로 들어갈 이유가 없어진다. */}
      {tab === 'applied' && current.length > 0 && (
        <TabNotice>
          <p>{SELECTION_RESULT_NOTICE}</p>
          <p>
            이용일이 {APPLICATION_LEAD_DAYS - 1}일 이내로 남은 신청은 직접 수정할 수 없습니다.
            고객센터 1:1 문의 이용 부탁드립니다.
          </p>
        </TabNotice>
      )}

      {tab === 'selected' && current.length > 0 && (
        <TabNotice>
          {/* 참여 확정 기한은 체험 흐름에만 있다 — 기자단만 담긴 목록에는 띄우지 않는다. */}
          {current.some((view) => !isPaidArticle(view.campaign.campaignType)) && (
            <p>
              참여 확정은 이용일 {SELF_SERVICE_CUTOFF_DAYS}일 전 23:59까지 해주세요. 기한이 지나면
              자동 취소됩니다.
            </p>
          )}
          <p>
            일정 변경과 참여 취소는 이용일 {SELF_SERVICE_CUTOFF_DAYS}일 전까지 직접 신청할 수
            있습니다.
          </p>
          <p>일정 변경은 캠페인당 {SCHEDULE_CHANGE_LIMIT}회만 신청할 수 있습니다.</p>
          <p>
            이용일이 {SELF_SERVICE_CUTOFF_DAYS}일 이내로 남았다면 고객센터 1:1 문의 이용
            부탁드립니다.
          </p>
        </TabNotice>
      )}

      {current.length === 0 ? (
        <Card>
          <CardHeader className="items-center py-12">
            <div className="text-muted-foreground flex items-center gap-2">
              <Inbox className="h-5 w-5" />
              <span className="text-sm">{TAB_EMPTY_TEXT[tab]}</span>
            </div>
          </CardHeader>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {current.map((view) => {
            // 타입별 라벨·인원 수집 여부 — 신청 폼·상세 화면과 같은 근거를 쓴다.
            const fields = applicationFieldConfig(view.campaign.campaignType);
            return (
              // 카드 전체를 <Link>로 감싸면 버튼이 앵커 안에 들어가(유효하지 않은
              // 마크업) 클릭이 상세로 새어 나간다. 링크는 본문에만 걸고 버튼은
              // 링크 밖 푸터에 둔다.
              // 본문(링크)과 버튼 줄 사이 구분선·간격은 카드가 divide-y로 준다.
              // 자식은 자기 바깥 여백을 갖지 않는다 — 상세 화면과 같은 규칙이다.
              <Card
                key={view.application.id}
                className="hover:border-primary gap-0 divide-y transition-colors"
              >
                <Link href={`/me/applications/${view.application.id}`} className="block">
                  {/* 상태에 따라 줄이 늘었다 줄었다 하는 자리라(취소 사유·마감·진행
                    안내) 요소마다 여백을 붙이지 않고 gap 하나로 맞춘다. */}
                  <CardHeader className="flex flex-col gap-2 pb-6">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">
                          {CAMPAIGN_TYPE_LABEL[view.campaign.campaignType]}
                        </Badge>
                        <Badge variant="outline">{CITY_LABEL[view.campaign.city]}</Badge>
                        <Badge variant="outline">{THEME_LABEL[view.campaign.theme]}</Badge>
                        <ApplicationStatusBadge
                          status={view.application.status}
                          campaignType={view.campaign.campaignType}
                          paysFee={paysManuscriptFee(
                            view.campaign.campaignType,
                            view.campaign.paidArticleFee,
                          )}
                        />
                        {/* 상태는 계속 `리턴 대기`이므로 늦은 건임을 뱃지로 갈라 보여준다. */}
                        <ReturnOverdueBadge
                          status={view.application.status}
                          contentDueAt={view.application.contentDueAt}
                        />
                        {/* 같은 이유 — 재제출 요청을 받아도 상태는 `확정정보 검토중`이다. */}
                        <ConfirmationResubmitBadge
                          status={view.application.status}
                          confirmationReviewStatus={view.application.confirmationReviewStatus}
                        />
                        <ApplicationProgressBadge
                          summary={view.changeSummary}
                          status={view.application.status}
                          campaignType={view.campaign.campaignType}
                        />
                      </div>
                      <span className="text-muted-foreground shrink-0 text-xs">
                        {view.application.appliedAt.slice(0, 10)} 신청
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <CardTitle className="text-base">{view.campaign.title}</CardTitle>
                      <CardDescription>
                        {fields.visitDateShortLabel} {view.application.visitDate}
                        {view.application.applicantTime ? ` ${view.application.applicantTime}` : ''}
                        {/* 인원을 받지 않는 타입(기자단)은 0/0이라 붙이지 않는다. */}
                        {fields.collectsHeadcount &&
                          ` · 성인 ${view.application.numAdults} · 소아 ${view.application.numChildren}`}
                      </CardDescription>
                    </div>
                    <ClosedReasonLine view={view} />
                    <ReturnDueLine view={view} />
                    <ConfirmDeadlineLine view={view} />
                    <NoticeLine view={view} />
                    <ApplicationProgressNotice
                      summary={view.changeSummary}
                      status={view.application.status}
                      campaignType={view.campaign.campaignType}
                    />
                  </CardHeader>
                </Link>
                <SelfServiceButtons
                  application={view.application}
                  campaignTitle={view.campaign.title}
                  campaignType={view.campaign.campaignType}
                  collectsApplicantTime={view.campaign.collectsApplicantTime}
                  theme={view.campaign.theme}
                  visitWindow={view.campaign.visitWindow}
                  baseHeadcount={view.campaign.baseHeadcount ?? null}
                  storeUrl={view.campaign.storeUrl}
                  fields={fields}
                  changeSummary={view.changeSummary}
                  extraApplicationFields={view.campaign.extraApplicationFields}
                  extraConfirmationFields={view.campaign.extraConfirmationFields}
                  confirmationAnswers={view.rawConfirmationAnswers}
                  extraAnswers={view.rawExtraAnswers}
                  locale={locale}
                  phone={profilePhone}
                  onOpen={setDialog}
                  className="flex flex-wrap justify-end gap-2 px-6 py-3"
                />
              </Card>
            );
          })}
        </div>
      )}

      <ApplicationChangeDialogs state={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

// 목록 위 안내 배너. 탭마다 내용은 다르지만 조형은 하나다 — 공용 컴포넌트로 빼지
// 않는다: ui/에 alert·callout 프리미티브가 없고 호출부가 이 파일 안 둘뿐이라,
// 공용화하면 이 화면에만 쓰이는 조형이 ui/에 하나 늘어난다.
// 자기 바깥 여백을 갖지 않는다 — 세로 간격은 바깥 컨테이너의 gap이 잡는다.
function TabNotice({ children }: { children: ReactNode }) {
  return (
    <div className="bg-muted/50 text-muted-foreground flex gap-2 rounded-md border px-3 py-2 text-xs">
      <Info className="mt-0.5 h-3 w-3 shrink-0" />
      <div className="flex flex-col gap-1">{children}</div>
    </div>
  );
}

// 끝난 건에 "어느 단계에서 왜 끝났는지"를 한 줄로 적는다. 상태 뱃지는 취소를
// 전부 `취소` 하나로 보여주는데, 검토 전 취소는 재신청이 되고 선정 이후 취소는
// 불이익이 있어 사용자에게 전혀 다른 의미다.
// 리턴 대기 카드의 마감 한 줄. **마감이 지나도 제출은 계속 가능하므로**
// (2026-08-24 결정) 경과 문구는 "제출할 수 없습니다"가 아니라 "며칠 지났다 +
// 지금도 낼 수 있다"다. 앞만 말하면 포기하고, 뒤만 말하면 늦은 걸 모른다.
function ReturnDueLine({ view }: { view: PublicApplicationView }) {
  const dueAt = view.application.contentDueAt;
  if (view.application.status !== 'awaiting_return' || !dueAt) return null;

  const daysLeft = returnDaysLeft(dueAt, new Date());
  if (daysLeft < 0) {
    return (
      <p className="text-destructive text-sm font-medium">
        콘텐츠 등록 마감일이 {-daysLeft}일 지났습니다 · 지금도 제출할 수 있습니다
      </p>
    );
  }
  return (
    <p className="text-sm font-medium text-yellow-700">
      콘텐츠 등록 마감: {formatKstDueDate(dueAt)} 24:00까지
    </p>
  );
}

// 선정 건의 참여 확정 기한. 리턴 마감 줄과 같은 자리·같은 굵기로 둔다 — 둘 다
// "언제까지 무엇을 해야 하는가"이고, 상태가 배타적이라(selected / awaiting_return)
// 한 카드에 함께 뜨지 않는다.
function ConfirmDeadlineLine({ view }: { view: PublicApplicationView }) {
  if (view.application.status !== 'selected') return null;
  const notice = confirmDeadlineNotice(view.campaign.campaignType, view.application.visitDate);
  if (!notice) return null;
  return <p className="text-sm font-medium text-blue-600">{notice}</p>;
}

// 운영팀이 이 건에 보낸 특이사항 안내가 있다는 한 줄. **뱃지로 하지 않는다** —
// 확인 처리가 없어 「미확인」이라 쓸 수 없고, 건수만 담은 뱃지는 한 번 안내를 받은
// 카드에 영구히 붙어 신호 역할을 못 한다.
//
// 건수 뒤에 최신 한 건을 괄호로 붙인다 — 건수만으로는 카드를 훑을 때 무엇에 관한
// 안내인지 알 수 없고, 시각이 없으면 여러 건 쌓인 카드에서 "방금 온 것인지"를 판단할
// 수 없다. 본문은 붙이지 않는다(상세에서 전문을 읽는다).
//
// 시각은 상세의 「운영팀 안내」 목록과 **같은 formatKstDateTime**을 쓴다 — 두 화면이
// 같은 값을 다른 모양으로 적으면 같은 안내인지 대조할 수 없다.
function NoticeLine({ view }: { view: PublicApplicationView }) {
  const summary = view.noticeSummary;
  if (!summary) return null;

  return (
    <p className="text-sm font-medium text-yellow-700">
      운영팀 안내사항 {summary.count}건<br />
      <span className="text-muted-foreground text-xs font-normal">
        (최근 안내: {summary.latestTitle} · {formatKstDateTime(summary.latestAt)})
      </span>
    </p>
  );
}

function ClosedReasonLine({ view }: { view: PublicApplicationView }) {
  const reason = closedReason(
    view.application.status,
    view.changeSummary.latestType,
    view.changeSummary.penaltyWaived,
  );
  if (!reason) return null;

  return (
    <div className="text-muted-foreground space-y-0.5 text-sm">
      <p className="font-medium">{reason.label}</p>
      {reason.note && <p>{reason.note}</p>}
    </div>
  );
}
