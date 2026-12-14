import { unstable_cache } from 'next/cache';

import { prisma } from '@/lib/prisma';

// Data Cache tag for SiteSetting reads. Writes purge it with updateTag.
export const SITE_SETTINGS_TAG = 'site-settings';

// The single SiteSetting row (id = 1). It only exists after the first save, so
// a missing row reads as the column defaults.
export const SITE_SETTING_ID = 1;

async function queryFaqGuideEnabled(): Promise<boolean> {
  const row = await prisma.siteSetting.findUnique({
    where: { id: SITE_SETTING_ID },
    select: { faqGuideEnabled: true },
  });
  return row?.faqGuideEnabled ?? false;
}

// Read by the public layout on every request, so it goes through the Data
// Cache instead of hitting the DB each time. The admin toggle purges the tag;
// the 60s revalidate is a safety-net TTL (same as getActiveBanners).
export const getFaqGuideEnabled = unstable_cache(queryFaqGuideEnabled, ['faq-guide-enabled'], {
  revalidate: 60,
  tags: [SITE_SETTINGS_TAG],
});

// Admin screen — always fresh, so the switch reflects the latest save.
export const getAdminFaqGuideEnabled = queryFaqGuideEnabled;
