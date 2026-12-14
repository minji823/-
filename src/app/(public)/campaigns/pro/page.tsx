import { getLocale, getTranslations } from 'next-intl/server';

import { CampaignBrowser } from '@/components/CampaignBrowser';
import type { Locale } from '@/lib/i18n/config';
import { kstToday } from '@/lib/kst';
import { getApplicantContext } from '@/lib/queries/applicant-context';
import { getPublicCampaigns } from '@/lib/queries/campaigns';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: 'PRO 캠페인',
  description:
    '검증된 인플루언서를 위한 PRO 등급 캠페인 모집 목록. 베트남 여행 협업 기회를 확인하세요.',
  path: '/campaigns/pro',
});

export default async function ProPage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const [campaigns, applicant] = await Promise.all([
    getPublicCampaigns(locale, { campaignType: 'pro' }),
    getApplicantContext(),
  ]);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="mb-2 text-xl">{t('enums.campaignType.pro')}</h1>
        <p className="text-muted-foreground">{t('campaignList.recruitingCopyPro')}</p>
      </div>

      <CampaignBrowser campaigns={campaigns} applicant={applicant} today={kstToday()} />
    </div>
  );
}
