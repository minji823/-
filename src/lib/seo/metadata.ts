import type { Metadata } from 'next';

import { PUBLIC_SITE_ORIGIN } from '@/lib/http/public-url';

// Brand name as search engines should see it. Korean-only and deliberately not
// an i18n key: locale is cookie-driven with no URL segment (i18n/request.ts),
// so one URL serves ko/en/vi and a crawler always gets ko. Everything in this
// module is therefore hardcoded Korean — see SEO_LOCALE below.
export const SITE_NAME = '캠페인 허브';

// Homepage title — what a search result shows as the site's name. Carries the
// region keywords, so it only applies to '/' (and routes with no title of their
// own); every other route stays '<page> | 캠페인 허브' via the root template.
export const HOME_TITLE = `${SITE_NAME} - 베트남 체험단 | 푸꾸옥 다낭 나트랑 호치민 하노이 전지역`;

// Kept under ~160 chars so neither Naver nor Google truncates it.
export const SITE_DESCRIPTION =
  '푸꾸옥·나트랑·다낭 베트남 여행 체험단·기자단 모집 플랫폼. 숙소·투어·티켓·맛집·마사지 캠페인을 신청하고 리턴 콘텐츠까지 한 곳에서 관리합니다.';

// Locale we render metadata in, independent of the viewer's UI language. The
// multilingual audience is authenticated partner staff, not search traffic
// (same rationale as i18n/request.ts), and og:locale must be a single value.
export const SEO_LOCALE = 'ko';
const OG_LOCALE = 'ko_KR';

export const SITE_ORIGIN = PUBLIC_SITE_ORIGIN;

// Preview card image for links shared to KakaoTalk / Naver / Facebook. Relative
// path — metadataBase (root layout) resolves it to an absolute URL, which every
// scraper requires. 1200×630 is the size all three consume, and width/height are
// declared because scrapers lay the card out from these tags before (or without)
// downloading the file. JPEG, not PNG: a flattened background can't be painted
// black by clients that mishandle an alpha channel.
export const DEFAULT_OG_IMAGE = {
  url: '/og/default.jpg',
  width: 1200,
  height: 630,
  alt: `${SITE_NAME} — 베트남 여행 체험단·기자단 모집`,
};

// Meta descriptions get cut off past ~160 characters. Collapse whitespace and
// trim on a word boundary so we don't emit a half-word followed by an ellipsis.
export function truncateForDescription(text: string, maxLen = 155): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  // Korean runs without spaces, so a space-less prefix is normal — only fall
  // back to the word boundary when there is one reasonably close to the end.
  return `${(lastSpace > maxLen * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export interface PageMetadataOptions {
  // Omit to inherit the root layout's default title (HOME_TITLE).
  // Anything else runs through the root's '%s | 캠페인 허브' template.
  title?: string;
  description: string;
  // Absolute path on the public origin, e.g. '/campaigns/sponsorship'. Becomes
  // both the canonical URL and og:url — metadataBase resolves it.
  path: string;
  // Absolute image URLs (campaign thumbnails live on Supabase Storage). Omit to
  // fall back to the site-wide preview card.
  images?: string[];
  // Keep out of the index but still follow links (search results, auth forms).
  noindex?: boolean;
}

// Assembles a route's Metadata so no page has to restate canonical/OG wiring.
// Only `title`, `description`, `path` are ever required.
export function pageMetadata({
  title,
  description,
  path,
  images,
  noindex,
}: PageMetadataOptions): Metadata {
  // The fallback has to be applied here, not just in the root layout: Next
  // merges metadata shallowly per field, so a page that declares `openGraph`
  // replaces the root's object outright — inherited images included. Every
  // route therefore restates an image, and a page with none gets the site card.
  const ogImages = images?.length ? images : [DEFAULT_OG_IMAGE];
  const ogTitle = title ? `${title} | ${SITE_NAME}` : HOME_TITLE;
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: OG_LOCALE,
      // og:title has no template applied to it, so spell out the brand here —
      // otherwise a shared link reads just "체험단 모집" with no attribution.
      title: ogTitle,
      description,
      url: path,
      images: ogImages,
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description,
      images: ogImages,
    },
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  };
}
