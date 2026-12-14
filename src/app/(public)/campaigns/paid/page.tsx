import { getLocale, getTranslations } from 'next-intl/server';

import { CampaignBrowser } from '@/components/CampaignBrowser';
import type { Locale } from '@/lib/i18n/config';
import { kstToday } from '@/lib/kst';
import { getApplicantContext } from '@/lib/queries/applicant-context';
import { getPublicCampaigns } from '@/lib/queries/campaigns';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: '기자단 모집',
  description:
    '원고료를 지급하는 베트남 여행 기자단 캠페인 모집 목록. 숙소·투어·맛집 기자단 모집 공고를 확인하고 바로 신청하세요.',
  path: '/campaigns/paid',
});

export default async function PaidArticlePage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const [campaigns, applicant] = await Promise.all([
    getPublicCampaigns(locale, { campaignType: 'paid_article' }),
    getApplicantContext(),
  ]);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="mb-2 text-xl">{t('enums.campaignType.paid_article')}</h1>
        <p className="text-muted-foreground">{t('campaignList.recruitingCopyPaidArticle')}</p>
      </div>

      <CampaignBrowser campaigns={campaigns} applicant={applicant} today={kstToday()} />
    </div>
  );
}
