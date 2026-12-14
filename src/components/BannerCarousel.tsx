'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import { HomeEmptyState } from '@/components/HomeEmptyState';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from '@/components/ui/carousel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/components/ui/utils';
import type { Banner } from '@/lib/domain';

// Home page hero carousel. Banners with a linkUrl render inside an anchor;
// otherwise the image is shown bare. When there are no active banners (after
// loading) we show a same-size fallback image so the layout doesn't collapse.
// The loading state is handled by <BannerCarouselSkeleton /> via Suspense.
export function BannerCarousel({ banners }: { banners: Banner[] }) {
  const [api, setApi] = useState<CarouselApi>();

  if (banners.length === 0) {
    return (
      <div className="mb-8 sm:mb-10">
        <HomeEmptyState className="aspect-[3/1] w-full" message="등록된 배너가 없습니다" />
      </div>
    );
  }

  return (
    <div className="mb-8 sm:mb-10">
      <Carousel opts={{ loop: banners.length > 1 }} className="w-full" setApi={setApi}>
        <CarouselContent>
          {banners.map((banner, i) => (
            <CarouselItem key={banner.id}>
              {/* 첫 장만 선로딩 — 홈 최상단 히어로라 이 이미지가 LCP다. 나머지
                  장은 스와이프·자동넘김 전까지 보이지 않으므로 lazy로 둔다. */}
              <BannerSlide banner={banner} priority={i === 0} />
            </CarouselItem>
          ))}
        </CarouselContent>
        {/* md 미만(모바일)에서는 화살표를 숨긴다 — 스와이프로 넘기면 되고, 작은
            화면에서 이미지 위에 얹히면 배너를 가린다. FeaturedCampaignCarousel과
            동일한 규칙. 대신 점 인디케이터로 몇 장 중 몇 번째인지 알린다. */}
        {banners.length > 1 && (
          <>
            <CarouselPrevious className="left-4 hidden md:inline-flex" />
            <CarouselNext className="right-4 hidden md:inline-flex" />
            <BannerDots api={api} count={banners.length} />
          </>
        )}
      </Carousel>
    </div>
  );
}

// 배너 위에 얹는 점 인디케이터. 현재 위치 표시 + 클릭(탭)으로 해당 배너로 이동.
// 밝은 배너에서도 보이도록 반투명 어두운 알약 위에 흰 점을 올린다.
function BannerDots({ api, count }: { api: CarouselApi; count: number }) {
  const [selected, setSelected] = useState(0);

  // 갱신은 embla의 select/reInit 이벤트에서만 — 초기값은 첫 슬라이드(0)라
  // 구독 시점에 따로 동기화할 필요가 없다.
  const onSelect = useCallback((api: CarouselApi) => {
    if (!api) return;
    setSelected(api.selectedScrollSnap());
  }, []);

  useEffect(() => {
    if (!api) return;
    api.on('select', onSelect);
    api.on('reInit', onSelect);
    return () => {
      api.off('select', onSelect);
      api.off('reInit', onSelect);
    };
  }, [api, onSelect]);

  return (
    <div className="absolute inset-x-0 bottom-1.5 flex justify-center sm:bottom-3">
      {/* 배너 높이가 화면 폭에 비례(aspect-[3/1])하므로 점·여백도 단계별로 키운다.
          모바일 4px · sm 5px · md 이상 6px. */}
      <div className="flex items-center gap-0.5 rounded-full bg-black/30 px-1.5 backdrop-blur-sm sm:gap-1 sm:px-2">
        {/* 어두운 알약은 점 높이(14/16px)까지만 — 배너를 덜 가리게. 대신 버튼에
            before 의사요소로 위아래 10px씩 보이지 않는 터치 영역을 덧댄다. */}
        {Array.from({ length: count }).map((_, i) => (
          <button
            key={i}
            type="button"
            aria-label={`${i + 1}번째 배너 보기`}
            aria-current={i === selected}
            onClick={() => api?.scrollTo(i)}
            className="group/dot relative flex h-3.5 items-center px-0.5 before:absolute before:inset-x-0 before:-inset-y-2.5 before:content-[''] sm:h-4 sm:px-1"
          >
            {/* 활성 점은 알약 모양으로 늘려 색·불투명도만으로 구분하지 않게 한다. */}
            <span
              className={cn(
                'h-1 rounded-full bg-white transition-all duration-200 sm:h-[5px] md:h-1.5',
                i === selected
                  ? 'w-2.5 opacity-100 sm:w-3.5 md:w-4'
                  : 'w-1 opacity-50 group-hover/dot:opacity-80 sm:w-[5px] md:w-1.5',
              )}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

// 로딩 중 표시할 배너 자리 placeholder. 실제 배너와 동일 높이(aspect-[3/1]).
export function BannerCarouselSkeleton() {
  return (
    <div className="mb-8 sm:mb-10">
      <Skeleton className="aspect-[3/1] w-full rounded-lg" />
    </div>
  );
}

function BannerSlide({ banner, priority }: { banner: Banner; priority: boolean }) {
  const img = (
    <div className="relative aspect-[3/1] w-full overflow-hidden rounded-lg">
      {/* 배너는 홈의 `container mx-auto px-4` 안을 꽉 채운다 — container는 1280에서
          캡되고(styles/tailwind.css) 좌우 px-4가 16px씩 빠지므로 실제 폭은
          `min(100vw, 1280px) - 32px`다. `100vw`로 두면 next/image가 항상 뷰포트
          폭짜리를 고르고 콘솔에 "not rendered at full viewport width" 경고를
          남긴다. 1280 미만에서는 calc로, 이상에서는 고정 1248px로 알린다. */}
      <Image
        src={banner.imageUrl}
        alt={banner.title}
        fill
        priority={priority}
        sizes="(max-width: 1280px) calc(100vw - 32px), 1248px"
        className="object-cover"
      />
    </div>
  );

  if (!banner.linkUrl) return img;

  // Use Link for internal paths so client routing kicks in; fall through to
  // an external <a> when the URL is absolute.
  const isExternal = /^https?:\/\//.test(banner.linkUrl);
  return isExternal ? (
    <a href={banner.linkUrl} target="_blank" rel="noopener noreferrer">
      {img}
    </a>
  ) : (
    <Link href={banner.linkUrl}>{img}</Link>
  );
}
