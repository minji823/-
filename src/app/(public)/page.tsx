import { getLocale } from 'next-intl/server';
import { Suspense } from 'react';

import { BannerCarousel, BannerCarouselSkeleton } from '@/components/BannerCarousel';
import { CityGridMenu } from '@/components/CityGridMenu';
import {
  FeaturedCampaignCarousel,
  FeaturedCampaignCarouselEmpty,
  FeaturedCampaignCarouselSkeleton,
} from '@/components/FeaturedCampaignCarousel';
import type { Locale } from '@/lib/i18n/config';
import { kstToday } from '@/lib/kst';
import { getActiveBanners } from '@/lib/queries/banners';
import { getActiveHomeCarousels } from '@/lib/queries/home-carousels';
import { JsonLd, organizationJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata, SITE_DESCRIPTION, SITE_NAME } from '@/lib/seo/metadata';

// No `title` — the homepage keeps the root layout's bare brand name rather
// than running through the '%s | 캠페인 허브' template.
export const metadata = pageMetadata({ description: SITE_DESCRIPTION, path: '/' });

// 배너·캐러셀은 admin이 큐레이션하는 런타임 데이터라 빌드 타임 정적 생성 대상이
// 아니다(빌드 시 DB 접근 → 실패). 매 요청 시 최신값으로 렌더한다.
export const dynamic = 'force-dynamic';

// Home page is intentionally a curation surface only — no full campaign list.
// Users browse by type via the navbar (체험단/기자단/이벤트). The campaign
// carousels are admin-curated via /admin/carousels.
//
// 배너·캐러셀은 각각 Suspense 경계로 감싸 데이터 로딩 중에는 Skeleton을 보여주고,
// 로딩이 끝난 뒤 실제로 보여줄 게 없으면 대체 이미지(빈 상태)를 보여준다.
export default async function HomePage() {
  return (
    // 아래 여백은 마지막 캐러셀의 mb(모바일 40 / sm 56)가 대부분 담당하므로
    // 페이지 자체 pb는 작게 둔다 — 위아래가 대칭으로 보이게.
    <div className="container mx-auto px-4 pt-6 pb-2 sm:pt-10 sm:pb-4">
      {/* Organization + WebSite 구조화 데이터. 브랜드명·사업자정보를 검색엔진이
          한 덩어리로 인식하게 하고, /search로 가는 사이트 검색을 노출한다. */}
      <JsonLd data={await organizationJsonLd()} />
      {/* 이 페이지는 큐레이션 면이라 화면에 제목이 없다. 문서에 h1이 하나도 없으면
          크롤러가 페이지 주제를 잡지 못하므로, 레이아웃에 영향이 없는 sr-only
          제목을 둔다(시각적 변화 없음). */}
      <h1 className="sr-only">{`${SITE_NAME} – 베트남 여행 체험단·기자단 모집`}</h1>
      <Suspense fallback={<BannerCarouselSkeleton />}>
        <BannerSection />
      </Suspense>
      <CityGridMenu />
      <Suspense
        fallback={
          <>
            <FeaturedCampaignCarouselSkeleton />
            <FeaturedCampaignCarouselSkeleton />
          </>
        }
      >
        <CarouselsSection />
      </Suspense>
    </div>
  );
}

async function BannerSection() {
  const banners = await getActiveBanners();
  // 빈 경우 BannerCarousel 내부에서 대체 이미지를 보여준다.
  return <BannerCarousel banners={banners} />;
}

async function CarouselsSection() {
  const carousels = await getActiveHomeCarousels((await getLocale()) as Locale);
  if (carousels.length === 0) return <FeaturedCampaignCarouselEmpty />;
  return (
    <>
      {carousels.map((carousel) => (
        <FeaturedCampaignCarousel
          key={carousel.id}
          title={carousel.title}
          campaigns={carousel.campaigns}
          today={kstToday()}
        />
      ))}
    </>
  );
}
