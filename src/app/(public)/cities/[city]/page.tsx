import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { CampaignBrowser } from '@/components/CampaignBrowser';
import {
  FeaturedCampaignCarousel,
  FeaturedCampaignCarouselSkeleton,
} from '@/components/FeaturedCampaignCarousel';
import { CITIES, cityIconUrl, type City } from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { kstToday } from '@/lib/kst';
import { getApplicantContext } from '@/lib/queries/applicant-context';
import { getPublicCampaigns } from '@/lib/queries/campaigns';
import { getActiveHomeCarousels } from '@/lib/queries/home-carousels';
import { pageMetadata, SEO_LOCALE } from '@/lib/seo/metadata';

function isCity(value: string): value is City {
  return (CITIES as readonly string[]).includes(value);
}

export async function generateMetadata({ params }: { params: Promise<{ city: string }> }) {
  const { city } = await params;
  // Invalid slug: emit nothing and let the page's notFound() handle it.
  if (!isCity(city)) return {};
  // Pin the locale — metadata is Korean regardless of the viewer's UI language
  // (see lib/seo/metadata.ts), so we can't use the ambient cookie locale here.
  const t = await getTranslations({ locale: SEO_LOCALE });
  const cityName = t(`enums.city.${city}`);
  return pageMetadata({
    title: `${cityName} 체험단·기자단 모집`,
    description: `${cityName} 지역 숙소·투어&티켓·차량·맛집&마사지 체험단·기자단 캠페인 모집 목록. 진행 중인 ${cityName} 캠페인을 확인하고 바로 신청하세요.`,
    path: `/cities/${city}`,
  });
}

export default async function CityPage({ params }: { params: Promise<{ city: string }> }) {
  const { city } = await params;
  if (!isCity(city)) notFound();

  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const [campaigns, applicant] = await Promise.all([
    getPublicCampaigns(locale, { city }),
    getApplicantContext(),
  ]);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-10 flex flex-col items-center gap-2">
        {/* 상세 페이지는 배경 없이 이미지만(홈 버튼과 달리 원형 배경 없음). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cityIconUrl(city)} alt="" aria-hidden className="h-16 w-16 object-contain" />
        {/* text-xl로 h2의 기존 크기를 유지한다 — theme.css가 h1을 --text-2xl,
            h2를 --text-xl로 두므로 유틸리티 없이 h1으로 바꾸면 커진다. */}
        <h1 className="text-xl">{t(`enums.city.${city}`)}</h1>
      </div>

      {/* 도시 캐러셀 — 아이콘 바로 아래, 필터·그리드 위. 캠페인 목록과 별도
          Suspense 경계로 감싸 캐러셀이 늦어도 목록이 먼저 뜨게 한다.
          **관리자가 만든 게 없으면 아무것도 그리지 않는다** — 홈과 달리 이 페이지는
          아래에 목록이 이미 있어서, 빈 상태 자리표시를 두면 목록이 밀려 내려간다. */}
      <Suspense fallback={<FeaturedCampaignCarouselSkeleton />}>
        <CityCarousels city={city} locale={locale} />
      </Suspense>

      <CampaignBrowser
        campaigns={campaigns}
        applicant={applicant}
        today={kstToday()}
        filterAxis="campaignType"
      />
    </div>
  );
}

async function CityCarousels({ city, locale }: { city: City; locale: Locale }) {
  const carousels = await getActiveHomeCarousels(locale, city);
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
