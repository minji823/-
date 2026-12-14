'use client';

import { Calendar, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';

import {
  CampaignTypeBadge,
  CityBadge,
  ManuscriptFeeBadge,
  RequiredSocialIcons,
  ThemeBadge,
} from '@/components/CampaignBadges';
import { CampaignCardSummary } from '@/components/CampaignCardSummary';
import { HomeEmptyState } from '@/components/HomeEmptyState';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '@/components/ui/carousel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/components/ui/utils';
import { isCampaignClosed, type Campaign } from '@/lib/domain';

// Horizontal carousel of campaigns for one home-page section. Fed by an
// admin-curated HomeCarousel — `title` is the section heading and `campaigns`
// are the pinned campaigns in display order.
export function FeaturedCampaignCarousel({
  title,
  campaigns,
  today,
}: {
  title: string;
  campaigns: Campaign[];
  // KST 오늘(YYYY-MM-DD). 서버 페이지가 kstToday()로 계산해 내려준다 —
  // 클라이언트에서 new Date()로 잡으면 자정 경계에서 SSR과 어긋난다.
  today: string;
}) {
  if (campaigns.length === 0) return null;

  return (
    <section className="mb-10 sm:mb-14">
      <div className="mb-4 flex items-center justify-between sm:mb-[30px]">
        <h3 className="text-xl font-semibold tracking-[-0.4px] sm:text-[25px] sm:tracking-[-0.5px]">
          {title}
        </h3>
      </div>
      {/* base·sm: 오른쪽을 화면 끝까지 full-bleed(mr-[calc(50%-50vw)])해서 다음
          카드가 컨테이너를 넘어 화면 가장자리로 흘러나가 보이게 한다. 왼쪽은
          제목과 정렬을 유지(첫 카드는 컨테이너 콘텐츠 좌측에 맞음). embla는
          overflow-hidden이 필수라 클리핑 제거는 불가 — 대신 클리핑 지점을 화면
          끝으로 민다.
          md+: 컨테이너로 복귀(mr-0) + 화살표용 좌우 여백(px-12). */}
      <Carousel opts={{ align: 'start' }} className="mr-[calc(50%-50vw)] md:mr-0 md:px-12">
        <CarouselContent className="-ml-4">
          {/* 화살표가 없는 base·sm에서는 다음 카드가 살짝 보이도록(peek) basis를 딱
              떨어지지 않게 잡아 슬라이드 가능함을 알린다. base는 가독성을 위해 약
              1.5개(2/3). 화살표가 생기는 md부터는 깔끔한 분수(md 1/3 · lg 1/4=4장). */}
          {campaigns.map((campaign) => (
            <CarouselItem
              key={campaign.id}
              className="basis-2/3 pl-4 sm:basis-[45%] md:basis-1/3 lg:basis-1/4"
            >
              <FeaturedCard campaign={campaign} today={today} />
            </CarouselItem>
          ))}
          {/* 끝 여백용 spacer 슬라이드. embla는 트랙의 trailing 패딩은 trim하지만
              실제 슬라이드(콘텐츠)는 trim하지 않으므로, 끝까지 스크롤해도 마지막
              카드가 화면 끝(full-bleed 지점)에 딱 붙지 않고 떨어진다. 너비는 vw로
              둬서 화면 크기에 비례하게(작은 화면=작은 여백). md+는 컨테이너 좌우
              여백이 있어 불필요하므로 0폭. */}
          <div className="shrink-0 basis-[20vw] md:basis-0" aria-hidden="true" />
        </CarouselContent>
        {/* md 미만(모바일)에서는 숨김 — 스와이프로 충분하므로. */}
        <CarouselPrevious className="left-0 hidden md:inline-flex" />
        <CarouselNext className="right-0 hidden md:inline-flex" />
      </Carousel>
    </section>
  );
}

function FeaturedCard({ campaign, today }: { campaign: Campaign; today: string }) {
  const t = useTranslations();
  const isClosed = isCampaignClosed(campaign, today);

  return (
    <Link href={`/campaigns/${campaign.id}`} className="block h-full">
      <Card className="hover:border-primary h-full gap-3 overflow-hidden rounded-[14px] transition-colors">
        {campaign.thumbnailUrl && (
          <div className="relative aspect-[4/3] w-full">
            {/* 마감 캠페인은 썸네일만 흑백. 목록 카드와 같은 규칙 — grayscale을
                래퍼에 걸면 아래 RequiredSocialIcons 오버레이까지 탈색된다. */}
            <Image
              src={campaign.thumbnailUrl}
              alt={campaign.title}
              fill
              sizes="(max-width: 768px) 90vw, 360px"
              className={cn('object-cover', isClosed && 'grayscale')}
            />
            {/* 목록 카드(CampaignBrowser)와 동일 — 필수 채널을 썸네일 좌상단에. */}
            <RequiredSocialIcons platforms={campaign.requiredSocials} />
            {/* 마감 뱃지는 썸네일 우상단 — 목록 카드와 같은 규칙. */}
            {isClosed && (
              <Badge variant="destructive" className="absolute top-2 right-2 z-10 shadow-sm">
                {t('enums.status.closed')}
              </Badge>
            )}
          </div>
        )}
        <CardHeader className="pt-3">
          {/* 목록 페이지(CampaignBrowser) 카드와 동일한 뱃지·크기: 4-up로 좁아진
              캐러셀 카드에 맞춰 기본 크기 사용(타입 · 원고료 · 도시 · 테마). 마감은
              썸네일 위에 있고, 썸네일이 없을 때만 여기에 둔다. 한 줄 제한도 같다 —
              넘치는 뒤쪽 뱃지는 통째로 빠진다. */}
          <div className="mb-2 flex max-h-6 flex-wrap items-start gap-2 overflow-hidden">
            <CampaignTypeBadge type={campaign.campaignType} closed={isClosed} />
            <ManuscriptFeeBadge campaign={campaign} />
            <CityBadge city={campaign.city} />
            <ThemeBadge theme={campaign.theme} />
            {isClosed && !campaign.thumbnailUrl && (
              <Badge variant="destructive">{t('enums.status.closed')}</Badge>
            )}
          </div>
          <CardTitle className="truncate text-lg">{campaign.title}</CardTitle>
        </CardHeader>
        {/* flex-1(높이 성장)과 line-clamp(-webkit-box)를 같은 요소에 두면 webkit이
            클램프 줄 수를 잘못 세어 3번째 줄이 삐져나온다 → 성장은 래퍼가, 클램프는
            내부 p가 맡도록 분리. */}
        <div className="flex-1 px-6">
          <CampaignCardSummary campaign={campaign} />
        </div>
        <CardContent>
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
      </Card>
    </Link>
  );
}

// 로딩 완료 후 큐레이션된 캐러셀이 하나도 없을 때 보여줄 대체 이미지(빈 상태).
export function FeaturedCampaignCarouselEmpty() {
  return (
    <section className="mb-10 sm:mb-14">
      <HomeEmptyState
        className="aspect-[3/1] w-full"
        message="표시할 캠페인이 없습니다"
        type="nothing"
      />
    </section>
  );
}

// 로딩 중 표시할 캐러셀 자리 placeholder. 실제 섹션과 같은 제목 높이 + 카드
// 레이아웃(FeaturedCard와 동일 구조)으로 맞춰 레이아웃이 무너지지 않게 한다.
export function FeaturedCampaignCarouselSkeleton() {
  return (
    <section className="mb-10 sm:mb-14">
      {/* 제목 자리 — 실제 h3의 높이·아래 여백과 맞춰 로딩 전후 점프를 없앤다. */}
      <Skeleton className="mb-4 h-7 w-40 sm:mb-[30px] sm:h-[30px]" />
      <div className="mr-[calc(50%-50vw)] overflow-hidden md:mr-0 md:px-12">
        <div className="-ml-4 flex">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="shrink-0 basis-2/3 pl-4 sm:basis-[45%] md:basis-1/3 lg:basis-1/4"
            >
              <SkeletonCard />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// FeaturedCard와 동일한 구조(이미지 aspect-[4/3] + 헤더/설명/푸터)로 높이를 맞춘
// 카드 placeholder.
function SkeletonCard() {
  return (
    <Card className="h-full gap-3 overflow-hidden">
      <Skeleton className="aspect-[4/3] w-full rounded-none" />
      <CardHeader className="pt-3">
        <div className="mb-2 flex flex-wrap gap-2">
          <Skeleton className="h-5 w-14 rounded-full" />
          <Skeleton className="h-5 w-12 rounded-full" />
          <Skeleton className="h-5 w-12 rounded-full" />
        </div>
        <Skeleton className="h-5 w-3/4" />
      </CardHeader>
      <div className="flex-1 space-y-2 px-6">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
      </div>
      <CardContent>
        <div className="flex gap-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-12" />
        </div>
      </CardContent>
    </Card>
  );
}
