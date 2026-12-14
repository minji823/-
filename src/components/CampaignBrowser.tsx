'use client';

import { Calendar, RotateCcw, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { ApplicationForm, type ApplicationFormPrefill } from '@/components/ApplicationForm';
import { BlockedApplyButton } from '@/components/BlockedApplyButton';
import {
  CampaignTypeBadge,
  CityBadge,
  ManuscriptFeeBadge,
  RequiredSocialIcons,
  ThemeBadge,
} from '@/components/CampaignBadges';
import { CampaignCardSummary } from '@/components/CampaignCardSummary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/components/ui/utils';
import {
  CAMPAIGN_SORTS,
  campaignFiltersFromSearchParams,
  DEFAULT_CAMPAIGN_SORT,
  type CampaignSort,
} from '@/lib/campaign-filter-params';
import {
  CAMPAIGN_TYPES,
  CITIES,
  isCampaignClosed,
  THEMES,
  type Campaign,
  type CampaignType,
} from '@/lib/domain';
import { setQueryParams } from '@/lib/url-query';

// 'all' = 축을 걸지 않음. 선택값 자체는 URL에서 읽으므로
// (campaignFiltersFromSearchParams) 여기서는 탭 목록을 만들 때만 쓴다.
type CampaignTypeFilter = 'all' | CampaignType;

// Shared spring for the sliding active-indicator (pill / underline). Snappy but
// settles without overshoot so it reads as "natural" rather than bouncy.
const INDICATOR_SPRING = { type: 'spring', stiffness: 500, damping: 38, mass: 0.8 } as const;

// A Radix TabsTrigger whose active background is a motion pill shared via
// `layoutId`, so selecting a different tab slides the pill across (rather than
// snapping). Radix keeps every trigger mounted, so mounting the indicator only
// in the active one drives the shared-layout animation. `layoutGroup` must be
// unique per tab set (e.g. 'pill-city' vs 'pill-theme').
function PillTrigger({
  value,
  active,
  layoutGroup,
  className,
  children,
}: {
  value: string;
  active: boolean;
  layoutGroup: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <TabsTrigger
      value={value}
      className={cn(
        // Dim inactive items (active stays foreground) to match the Figma spec.
        'data-[state=inactive]:text-muted-foreground relative data-[state=active]:bg-transparent data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent',
        className,
      )}
    >
      {active && (
        <motion.span
          layoutId={layoutGroup}
          transition={INDICATOR_SPRING}
          className="bg-card absolute inset-0 rounded-xl shadow-sm"
        />
      )}
      <span className="relative z-10">{children}</span>
    </TabsTrigger>
  );
}

export interface ApplicantContext {
  prefill: ApplicationFormPrefill;
  // 'influencer' = can apply; 'admin' | 'brand' = logged in but wrong role
  role: 'influencer' | 'admin' | 'brand';
  // 가입 미완료(카카오 온보딩 미완 · 계정 통합 결정 대기)면 신청 불가 — 열람만 된다.
  onboarded: boolean;
  // 이미 지원해 **재신청이 막힌** 캠페인 id (getApplicantContext가 서버에서 reapplyMode로
  // 걸러 내려준다 — 가장 최근 지원건이 리턴 승인까지 끝났거나 검토 대기 단계에서 본인이
  // 취소한 건이면 다시 신청할 수 있으므로 여기 없다). 인플루언서가 아니면 빈 배열.
  appliedCampaignIds: string[];
}

// Which axis/axes appear as filter rows.
//   'city'         — /campaigns/{type} pages (type is pre-filtered server-side)
//   'campaignType' — /cities/{city} pages   (city is pre-filtered server-side)
//   'all'          — /search (nothing pre-filtered → show type + city both)
// The theme filter is always shown below.
export type FilterAxis = 'city' | 'campaignType' | 'all';

// 목록 정렬. **마감 건은 어떤 정렬에서든 맨 뒤로 보낸다**(2026-11-03 사용자 결정) —
// 예전에는 순수 정렬로 두고 흑백 썸네일·「마감」 뱃지로만 구분했는데, 마감 건이 모집
// 중인 캠페인 사이에 끼어 신청할 수 있는 것을 찾으려면 목록을 끝까지 훑어야 했다.
// 섹션은 다시 나누지 않는다 — 한 그리드 안에서 모집 중 묶음 뒤에 마감 묶음이 오고,
// 각 묶음 안에서는 고른 정렬이 그대로 걸린다.
//
// 마지막 키는 항상 id다 — 동률이 남으면 리렌더마다 카드 순서가 흔들린다.
function sortCampaigns(campaigns: Campaign[], sort: CampaignSort, today: string): Campaign[] {
  // 비교마다 다시 판정하지 않도록 한 번만 계산해 둔다.
  const closed = new Map(campaigns.map((c) => [c.id, isCampaignClosed(c, today)]));
  return [...campaigns].sort((a, b) => {
    const aClosed = closed.get(a.id)!;
    const bClosed = closed.get(b.id)!;
    if (aClosed !== bClosed) return aClosed ? 1 : -1;
    if (sort === 'deadline') {
      // 상시모집(마감일 없음)은 오름차순에서 **항상 마지막**. Postgres의
      // nulls: 'last'와 같은 규칙으로, 어드민 목록 buildOrderBy와 어긋나지 않게 한다.
      const aEnd = a.applicationEndAt;
      const bEnd = b.applicationEndAt;
      if (aEnd !== bEnd) {
        if (!aEnd) return 1;
        if (!bEnd) return -1;
        return aEnd < bEnd ? -1 : 1;
      }
    }
    // 'latest'의 1차 키이자 'deadline'의 동률 타이브레이크.
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return a.id < b.id ? -1 : 1;
  });
}

// CampaignBrowser shows a flat list of cards with primary-axis + theme filters.
// The orthogonal axis (whichever isn't `filterAxis`) is pre-filtered server-side
// via getPublicCampaigns; this component is otherwise type-agnostic.
export function CampaignBrowser({
  campaigns,
  applicant,
  today,
  filterAxis = 'city',
  sortable = true,
  showResultCount = false,
}: {
  campaigns: Campaign[];
  applicant: ApplicantContext | null;
  // KST 오늘(YYYY-MM-DD). **서버 페이지가 kstToday()로 계산해 내려준다** — 여기서
  // new Date()로 잡으면 자정 경계와 해외 접속에서 SSR 결과와 어긋난다. 마감 판정의
  // 기준일이라 필수 prop이다(옵셔널로 두면 빠뜨려도 컴파일러가 못 잡는다).
  today: string;
  filterAxis?: FilterAxis;
  // 정렬 드롭다운 노출. **/search는 꺼야 한다** — 검색 결과는 서버가 적합도로 세워
  // 보내므로, 기본값 '최신순'으로 다시 세우면 그 순위가 통째로 사라진다.
  sortable?: boolean;
  // Show a "N campaigns" line above the results reflecting the *filtered* count
  // (used on /search). Off elsewhere.
  showResultCount?: boolean;
}) {
  const t = useTranslations();
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);

  // **선택 상태는 URL이 단일 진실이다.** useState로 복사해 두지 않는 이유는 그 순간
  // 진실이 두 벌이 되어 마운트 이후 갈릴 수 있기 때문이다 — 뒤로가기로 돌아오면
  // 주소창엔 필터가 남아 있는데 화면만 '전체'로 돌아가는 식으로 어긋난다.
  // 쓰기는 setQueryParams(replaceState)이고 Next가 그 호출에 맞춰 useSearchParams를
  // 갱신하므로, 파라미터를 쓰면 이 값이 다시 읽혀 리렌더된다. **그 동기화는 공짜가
  // 아니다** — setQueryParams가 history state로 null을 넘겨야만 성립한다(거기 주석 참고).
  const searchParams = useSearchParams();
  const {
    campaignType: selectedCampaignType,
    city: selectedCity,
    theme: selectedTheme,
    sort: selectedSort,
  } = campaignFiltersFromSearchParams(searchParams);

  // 기본값('all' / 'latest')이면 파라미터를 지운다 — 공유 링크에 기본 선택이 남지 않는다.
  function selectFilter(key: 'type' | 'city' | 'theme', value: string) {
    setQueryParams({ [key]: value === 'all' ? null : value });
  }

  function selectSort(value: CampaignSort) {
    setQueryParams({ sort: value === DEFAULT_CAMPAIGN_SORT ? null : value });
  }

  // Clear every shown filter back to 'all' and drop the params from the URL.
  // **정렬은 건드리지 않는다** — 「필터 초기화」는 필터 축만 되돌리는 버튼이고,
  // 정렬은 보기 방식이라 축이 다르다.
  function resetFilters() {
    setQueryParams({ type: null, city: null, theme: null });
  }

  // A filter is applied only when its control is shown (so pre-filtered axes on
  // the type/city pages don't double-filter).
  const showCity = filterAxis === 'city' || filterAxis === 'all';
  const showCampaignType = filterAxis === 'campaignType' || filterAxis === 'all';

  const hasActiveFilter =
    (showCity && selectedCity !== 'all') ||
    (showCampaignType && selectedCampaignType !== 'all') ||
    selectedTheme !== 'all';

  const filtered = campaigns.filter((c) => {
    if (showCity && selectedCity !== 'all' && c.city !== selectedCity) return false;
    if (
      showCampaignType &&
      selectedCampaignType !== 'all' &&
      c.campaignType !== selectedCampaignType
    )
      return false;
    if (selectedTheme !== 'all' && c.theme !== selectedTheme) return false;
    return true;
  });

  // 검색 결과는 서버가 적합도 순으로 보내 준 것이라 다시 세우지 않는다.
  const sorted = sortable ? sortCampaigns(filtered, selectedSort, today) : filtered;

  return (
    <>
      <div className="mb-8 flex flex-col items-center gap-8">
        {showCampaignType && (
          <div
            role="tablist"
            aria-label={t('campaignList.filterCampaignType')}
            className="flex flex-wrap items-center justify-center gap-6"
          >
            {(['all', ...CAMPAIGN_TYPES] as CampaignTypeFilter[]).map((type) => {
              const isActive = selectedCampaignType === type;
              return (
                <button
                  key={type}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    selectFilter('type', type);
                  }}
                  className={cn(
                    'relative pb-1 text-lg transition-colors',
                    isActive
                      ? 'text-primary font-bold'
                      : 'text-muted-foreground hover:text-foreground font-medium',
                  )}
                >
                  {type === 'all' ? t('enums.filter.all') : t(`enums.campaignType.${type}`)}
                  {isActive && (
                    <motion.span
                      layoutId="underline-type"
                      transition={INDICATOR_SPRING}
                      className="bg-primary absolute inset-x-0 bottom-0 h-0.5 rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {showCity && (
          <div className="flex w-full flex-col items-center gap-2">
            <div className="sr-only">{t('campaignList.filterCity')}</div>
            {/* 좁은 화면에서 탭바가 컨테이너를 넘으면 가로 스크롤(맞으면 중앙 정렬). */}
            <div className="w-full overflow-x-auto">
              <Tabs
                value={selectedCity}
                onValueChange={(v) => {
                  selectFilter('city', v);
                }}
                className="mx-auto w-max"
              >
                <TabsList className="sm:inline-grid sm:w-auto sm:grid-cols-4">
                  <PillTrigger
                    value="all"
                    active={selectedCity === 'all'}
                    layoutGroup="pill-city"
                    className="min-w-16"
                  >
                    {t('enums.filter.all')}
                  </PillTrigger>
                  {CITIES.map((city) => (
                    <PillTrigger
                      key={city}
                      value={city}
                      active={selectedCity === city}
                      layoutGroup="pill-city"
                      className="min-w-16"
                    >
                      {t(`enums.city.${city}`)}
                    </PillTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          </div>
        )}

        <div className="flex w-full flex-col items-center gap-2">
          <div className="sr-only">{t('campaignList.filterTheme')}</div>
          {/* 전체+테마 7종이라 모바일 한 줄은 비좁다 — 모바일은 4열 그리드로 감싸고,
              sm 이상에선 단일 pill 7열 한 줄로 복귀. */}
          <div className="w-full">
            <Tabs
              value={selectedTheme}
              onValueChange={(v) => {
                selectFilter('theme', v);
              }}
              className="w-full sm:mx-auto sm:w-max"
            >
              {/* 두 줄로 감기는 모바일에선 rounded-full이 안쪽 pill(rounded-xl)보다
                  과하게 둥글어 어긋난다 — 배경은 rounded-2xl로 맞추고, 한 줄로 펴지는
                  sm 이상에서만 rounded-full pill 형태로 복귀. */}
              <TabsList className="grid h-auto w-full grid-cols-4 rounded-2xl sm:inline-grid sm:h-9 sm:w-auto sm:grid-cols-7 sm:rounded-full">
                <PillTrigger value="all" active={selectedTheme === 'all'} layoutGroup="pill-theme">
                  {t('enums.filter.all')}
                </PillTrigger>
                {THEMES.map((theme) => (
                  <PillTrigger
                    key={theme}
                    value={theme}
                    active={selectedTheme === theme}
                    layoutGroup="pill-theme"
                  >
                    {t(`enums.theme.${theme}`)}
                  </PillTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
        </div>
      </div>

      {/* min-h-8 = 리셋 버튼 높이. 버튼이 토글돼도 행 높이가 안 변해 레이아웃이
          움찔거리지 않는다. 정렬 드롭다운이 우측에 상주하므로 행 자체는 항상 그린다. */}
      <div className="mb-4 flex min-h-8 items-center justify-between gap-2">
        {showResultCount ? (
          <p className="text-muted-foreground text-sm">
            {t('search.resultsCount', { count: filtered.length })}
          </p>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          {hasActiveFilter && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              <RotateCcw className="mr-1.5 h-4 w-4" />
              {t('campaignList.resetFilters')}
            </Button>
          )}
          {sortable && (
            <Select value={selectedSort} onValueChange={(v) => selectSort(v as CampaignSort)}>
              <SelectTrigger size="sm" className="w-36" aria-label={t('campaignList.sortLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {CAMPAIGN_SORTS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {t(`campaignList.sort.${option}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {/* 모집 중/마감을 두 섹션으로 갈라 두던 것을 한 그리드로 합쳤다(2026-09-22) —
          정렬 드롭다운이 목록 전체에 걸려야 하는데 섹션이 있으면 축이 둘이 된다.
          마감 건은 sortCampaigns가 맨 뒤로 보내고, 흑백 썸네일 + 「마감」 뱃지로 구분된다. */}
      {sorted.length > 0 ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {sorted.map((campaign, i) => (
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              applicant={applicant}
              today={today}
              /* 첫 줄(xl에서 최대 4장)만 선로딩한다 — 이 목록의 LCP는 첫 카드
                 썸네일이라 lazy로 두면 뷰포트 판정 뒤에야 요청이 나간다. 4는
                 위 grid의 최대 열 수와 같은 값이고, 그 뒤 카드는 lazy로 남긴다
                 (전부 priority로 주면 대역폭을 첫 화면에서 다 써 오히려 느려진다). */
              priority={i < 4}
              onApply={() => setSelectedCampaign(campaign)}
            />
          ))}
        </div>
      ) : (
        <div className="text-muted-foreground py-16 text-center">{t('campaignList.empty')}</div>
      )}

      <Dialog open={!!selectedCampaign} onOpenChange={() => setSelectedCampaign(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selectedCampaign?.title}</DialogTitle>
            <DialogDescription>{t('campaignList.applyDialogDescription')}</DialogDescription>
          </DialogHeader>
          {selectedCampaign && applicant?.role === 'influencer' && (
            <ApplicationForm
              campaign={selectedCampaign}
              prefill={applicant.prefill}
              onClose={() => setSelectedCampaign(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function CampaignCard({
  campaign,
  applicant,
  today,
  priority,
  onApply,
}: {
  campaign: Campaign;
  applicant: ApplicantContext | null;
  today: string;
  priority: boolean;
  onApply: () => void;
}) {
  const t = useTranslations();
  const isClosed = isCampaignClosed(campaign, today);

  return (
    <Card className="flex flex-col gap-3 overflow-hidden">
      {campaign.thumbnailUrl && (
        <Link
          href={`/campaigns/${campaign.id}`}
          className="relative block aspect-[4/3] w-full overflow-hidden"
        >
          {/* 마감 캠페인은 썸네일만 흑백으로 죽인다. grayscale을 래퍼(Link)에 걸면
              아래 RequiredSocialIcons 오버레이까지 탈색돼 정보성 아이콘이 죽으므로
              <Image> 자신에게만 건다. */}
          <Image
            src={campaign.thumbnailUrl}
            alt={campaign.title}
            fill
            priority={priority}
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 360px"
            className={cn('object-cover', isClosed && 'grayscale')}
          />
          {/* 이 캠페인이 어떤 채널로 리턴을 요구하는지 — 목록에서 바로 걸러낼 수
              있게 썸네일 좌상단에 올린다. */}
          <RequiredSocialIcons platforms={campaign.requiredSocials} />
          {/* 마감 뱃지는 썸네일 우상단(2026-11-30) — 정보 뱃지 줄에 두면 한 줄 제한에
              밀려 빠질 수 있고, 흑백 썸네일과 한 자리에 있어야 바로 읽힌다. */}
          {isClosed && (
            <Badge variant="destructive" className="absolute top-2 right-2 z-10 shadow-sm">
              {t('enums.status.closed')}
            </Badge>
          )}
        </Link>
      )}
      <CardHeader className="pt-3">
        {/* 뱃지는 한 줄만 쓴다(2026-11-30) — 줄바꿈되면 그 카드만 키가 커지고, stretch로
            높이를 맞추는 같은 줄의 형제 카드가 전부 따라 커진다. 높이를 한 줄(24px)로
            묶고 넘치는 줄을 숨기므로, 자리가 모자라면 뒤쪽 뱃지가 반쯤 잘리지 않고
            통째로 빠진다. 캐러셀 카드(FeaturedCampaignCarousel)도 같은 규칙. */}
        <div className="mb-2 flex max-h-6 flex-wrap items-start gap-2 overflow-hidden">
          <CampaignTypeBadge type={campaign.campaignType} closed={isClosed} />
          <ManuscriptFeeBadge campaign={campaign} />
          <CityBadge city={campaign.city} />
          <ThemeBadge theme={campaign.theme} />
          {/* 썸네일이 없는 카드만 마감을 여기에 둔다 — 올릴 사진이 없다. */}
          {isClosed && !campaign.thumbnailUrl && (
            <Badge variant="destructive">{t('enums.status.closed')}</Badge>
          )}
        </div>
        <CardTitle className="truncate text-lg">
          <Link href={`/campaigns/${campaign.id}`} className="hover:underline">
            {campaign.title}
          </Link>
        </CardTitle>
        <CardDescription className="text-xs">{campaign.businessName}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {/* 제공 내역을 보여준다 — 목록에서 가장 먼저 알고 싶은 것이 "뭘 받는지"다.
            캐러셀 카드와 같은 블록을 쓴다(기자단은 둘째 줄이 원고료).
            flex-1(높이 성장)과 line-clamp를 같은 요소에 두면 webkit이 클램프 줄 수를
            잘못 세므로, 성장은 이 래퍼가 맡고 클램프는 블록 내부가 맡는다. */}
        <div className="flex-1">
          <CampaignCardSummary campaign={campaign} />
        </div>
        <div className="text-muted-foreground flex items-center gap-4 text-sm">
          <div className="flex items-center gap-1">
            <Calendar className="h-4 w-4" />
            <span>
              {campaign.isAlwaysOpen ? t('campaign.alwaysOpen') : `~${campaign.applicationEndAt}`}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Users className="h-4 w-4" />
            <span>
              {campaign.applicantCount}/{campaign.totalSpots}
            </span>
          </div>
        </div>
      </CardContent>
      <CardFooter className="flex-col items-stretch gap-2">
        <ApplyButton
          campaignId={campaign.id}
          isClosed={isClosed}
          applicant={applicant}
          onApply={onApply}
        />
        <Button asChild variant="ghost" size="sm">
          {/* target=_blank per 2026-06-04 회의록: 자세히보기는 새 탭에서 열어 form 입력 보존. */}
          <Link href={`/campaigns/${campaign.id}`} target="_blank" rel="noopener noreferrer">
            {t('common.viewDetails')}
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}

function ApplyButton({
  campaignId,
  isClosed,
  applicant,
  onApply,
}: {
  campaignId: string;
  isClosed: boolean;
  applicant: ApplicantContext | null;
  onApply: () => void;
}) {
  const t = useTranslations();

  // **마감보다 먼저 본다.** 둘 다 해당하면 「지원 완료」가 더 쓸모 있는 답이다 —
  // 마감 사실은 흑백 썸네일과 「마감」 뱃지가 이미 말하고 있지만, 내가 지원했다는
  // 사실은 이 버튼 말고는 목록 어디에도 없다.
  if (applicant?.appliedCampaignIds.includes(campaignId)) {
    return <BlockedApplyButton reason="applied" />;
  }

  if (isClosed) return <BlockedApplyButton reason="closed" />;

  if (!applicant) {
    return (
      <Button asChild className="w-full">
        <Link href={`/login?redirect=/#campaign-${campaignId}`}>{t('campaign.loginAndApply')}</Link>
      </Button>
    );
  }

  if (applicant.role !== 'influencer') {
    return (
      <Button className="w-full" disabled>
        {t('campaignList.influencerOnly')}
      </Button>
    );
  }

  // 상세 사이드바(ApplyCallToAction)와 같은 순서·같은 갈래를 갖는다 — 카드에만
  // 이 분기가 없으면 목록에서는 폼이 열리고 제출 뒤에야 막힌다.
  if (!applicant.onboarded) {
    return (
      <Button asChild className="w-full">
        <Link href="/onboarding?blocked=1">{t('campaign.finishSignupToApply')}</Link>
      </Button>
    );
  }

  return (
    <Button className="w-full" onClick={onApply}>
      {t('campaign.apply')}
    </Button>
  );
}
