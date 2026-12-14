import { getLocale, getTranslations } from 'next-intl/server';

import { CampaignBrowser } from '@/components/CampaignBrowser';
import type { Locale } from '@/lib/i18n/config';
import { kstToday } from '@/lib/kst';
import { getApplicantContext } from '@/lib/queries/applicant-context';
import { getPublicCampaigns } from '@/lib/queries/campaigns';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: '체험단 모집',
  description:
    '푸꾸옥·나트랑·다낭 숙소·투어&티켓·차량·맛집&마사지 체험단 캠페인 모집 목록. 진행 중인 베트남 여행 체험단을 확인하고 바로 신청하세요.',
  path: '/campaigns/sponsorship',
});

export default async function SponsorshipPage() {
  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const [campaigns, applicant] = await Promise.all([
    getPublicCampaigns(locale, { campaignType: 'sponsorship' }),
    getApplicantContext(),
  ]);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8">
        <h1 className="mb-2 text-xl">{t('enums.campaignType.sponsorship')}</h1>
        <p className="text-muted-foreground">{t('campaignList.recruitingCopySponsorship')}</p>
      </div>

      <CampaignBrowser campaigns={campaigns} applicant={applicant} today={kstToday()} />
    </div>
  );
}
