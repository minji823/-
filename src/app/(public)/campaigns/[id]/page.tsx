import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { CampaignDetailView } from '@/components/CampaignDetailView';
import { renderCampaignBodyHtml } from '@/lib/campaign-body-html';
import { CAMPAIGN_TYPE_PATH } from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { kstToday } from '@/lib/kst';
import { buildMapEmbedSrc } from '@/lib/maps/embed';
import { getApplicantContext } from '@/lib/queries/applicant-context';
import { getCampaignDetail } from '@/lib/queries/campaigns';
import { breadcrumbJsonLd, JsonLd } from '@/lib/seo/json-ld';
import { pageMetadata, SEO_LOCALE, SITE_NAME, truncateForDescription } from '@/lib/seo/metadata';
import { APPLY_RESUME_PARAM } from '@/lib/social/application-socials';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Korean regardless of the viewer's locale, matching the rest of our
  // metadata. getCampaignDetail is React-cache()d, so for ko visitors this
  // shares the page's own query instead of adding a second one.
  const detail = await getCampaignDetail(id, SEO_LOCALE);
  // Hidden / deleted / draft campaigns return null; the page calls notFound().
  if (!detail) return {};
  const { campaign } = detail;
  return pageMetadata({
    title: campaign.title,
    // intro is the one-paragraph summary authors write for the card, which is
    // exactly what a meta description wants. The section bodies are rich text
    // and far too long. Fall back to a composed line when intro is empty.
    description: truncateForDescription(
      campaign.intro || `${campaign.businessName} ${campaign.title} 캠페인 모집 안내입니다.`,
    ),
    path: `/campaigns/${id}`,
    // Already an absolute Supabase Storage URL. Omitted when the campaign has
    // no thumbnail — better no preview card than an empty one.
    images: campaign.thumbnailUrl ? [campaign.thumbnailUrl] : undefined,
  });
}

export default async function CampaignDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [APPLY_RESUME_PARAM]?: string }>;
}) {
  const { id } = await params;
  // 신청 폼 → 내 정보 → 돌아온 경우(profileEditHrefForApply). 신청 모달을 다시 연다.
  const resumeApply = (await searchParams)[APPLY_RESUME_PARAM] === '1';
  const locale = (await getLocale()) as Locale;
  // 신청 폼 prefill(등록 소셜 채널·스냅샷 포함)은 목록 페이지와 동일한 공용 빌더로
  // 구성한다. 게스트는 null, 인플루언서만 소셜 prefill이 채워진다.
  const [detail, applicant] = await Promise.all([
    getCampaignDetail(id, locale),
    getApplicantContext(),
  ]);
  if (!detail) notFound();

  // 본문 섹션을 서버에서 HTML로 직렬화한다 — CampaignDetailView가 클라이언트
  // 컴포넌트라 async 서버 컴포넌트를 자식으로 둘 수 없다. 이걸 여기서 하지 않으면
  // 본문이 초기 HTML에 안 담겨 크롤러에게 빈 페이지로 보인다.
  const bodyHtml = await renderCampaignBodyHtml(detail.campaign);
  const { campaign } = detail;
  // Korean labels regardless of the viewer's locale — structured data targets
  // crawlers, which always see ko (see lib/seo/metadata.ts).
  const tSeo = await getTranslations({ locale: SEO_LOCALE });

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: SITE_NAME, path: '/' },
          {
            name: tSeo(`enums.campaignType.${campaign.campaignType}`),
            path: CAMPAIGN_TYPE_PATH[campaign.campaignType],
          },
          { name: campaign.title, path: `/campaigns/${id}` },
        ])}
      />
      <CampaignDetailView
        campaign={campaign}
        bodyHtml={bodyHtml}
        brandName={detail.brandName}
        applicantCount={detail.applicantCount}
        applicant={applicant}
        today={kstToday()}
        mapEmbedSrc={buildMapEmbedSrc(campaign, locale)}
        resumeApply={resumeApply}
      />
    </>
  );
}
