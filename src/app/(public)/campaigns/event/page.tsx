import { getLocale, getTranslations } from 'next-intl/server';

import { CampaignBrowser } from '@/components/CampaignBrowser';
import type { Locale } from '@/lib/i18n/config';
import { kstToday } from '@/lib/kst';
import { getApplicantContext } from '@/lib/queries/applicant-context';
import { getPublicCampaigns } from '@/lib/queries/campaigns';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: '이벤트',
  description: '캠페인 허브에서 진행하는 이벤트 목록. 진행 중인 이벤트를 확인하고 참여하세요.',
  path: '/campaigns/event',
});

export default async function EventPage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const [campaigns, applicant] = await Promise.all([
    getPublicCampaigns(locale, { campaignType: 'event' }),
    getApplicantContext(),
  ]);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="mb-2 text-xl">{t('enums.campaignType.event')}</h1>
        <p className="text-muted-foreground">-</p>
      </div>

      <CampaignBrowser campaigns={campaigns} applicant={applicant} today={kstToday()} />
    </div>
  );
}
