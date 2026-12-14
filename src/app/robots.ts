import type { MetadataRoute } from 'next';

import { SITE_ORIGIN } from '@/lib/seo/metadata';

// Paths with nothing indexable behind them. The auth-gated ones (/me, /brand,
// /support/inquiry, …) redirect anonymous requests to /login, so a crawler
// would only ever collect login redirects; /admin is additionally blocked by
// an X-Robots-Tag header (next.config.ts) and meta robots ((admin)/layout.tsx).
// /search is excluded because query-string result pages are unbounded — it also
// carries its own noindex so a crawler arriving from a link still skips it.
const DISALLOW = [
  '/admin',
  '/api/',
  '/auth/',
  '/me',
  '/brand',
  '/onboarding',
  '/change-password',
  '/link-account',
  '/reset-password',
  '/find-id',
  '/support/inquiry',
  '/search',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: DISALLOW },
      // Naver's crawler. Covered by the wildcard rule already, but Search
      // Advisor's robots.txt diagnostic looks for an explicit Yeti rule.
      { userAgent: 'Yeti', allow: '/', disallow: DISALLOW },
    ],
    sitemap: `${SITE_ORIGIN}/sitemap.xml`,
  };
}
