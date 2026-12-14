import type { MetadataRoute } from 'next';

import { CAMPAIGN_TYPE_PATH, CAMPAIGN_TYPES, CITIES } from '@/lib/domain';
import { getCampaignSitemapEntries } from '@/lib/queries/campaigns';
import { getNoticeSitemapEntries } from '@/lib/queries/notices';
import { SITE_ORIGIN } from '@/lib/seo/metadata';

// Campaigns and notices are runtime DB rows, so this can't be prerendered at
// build time (the CI build has no database) — same reason the home page is
// force-dynamic. Crawlers fetch the sitemap rarely, so a query per hit is fine.
export const dynamic = 'force-dynamic';

function url(path: string, changeFrequency: 'daily' | 'weekly' | 'monthly', priority: number) {
  return { url: `${SITE_ORIGIN}${path}`, lastModified: new Date(), changeFrequency, priority };
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [campaigns, notices] = await Promise.all([
    getCampaignSitemapEntries(),
    getNoticeSitemapEntries(),
  ]);

  return [
    url('/', 'daily', 1),
    ...CAMPAIGN_TYPES.map((type) => url(CAMPAIGN_TYPE_PATH[type], 'daily', 0.9)),
    ...CITIES.map((city) => url(`/cities/${city}`, 'daily', 0.8)),
    url('/support/notices', 'weekly', 0.5),
    url('/support/faq', 'monthly', 0.5),
    url('/login', 'monthly', 0.3),
    url('/signup', 'monthly', 0.3),
    url('/terms', 'monthly', 0.2),
    url('/privacy', 'monthly', 0.2),
    // Campaign detail pages are the actual search-landing content, so they get
    // real lastmod values rather than the generated-at stamp above.
    ...campaigns.map(({ id, updatedAt }) => ({
      url: `${SITE_ORIGIN}/campaigns/${id}`,
      lastModified: updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    ...notices.map(({ id, updatedAt }) => ({
      url: `${SITE_ORIGIN}/support/notices/${id}`,
      lastModified: updatedAt,
      changeFrequency: 'monthly' as const,
      priority: 0.4,
    })),
  ];
}
