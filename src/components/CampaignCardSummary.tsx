'use client';

import { useTranslations } from 'next-intl';

import { cn } from '@/components/ui/utils';
import { formatPaidArticleFee, paysManuscriptFee, type Campaign } from '@/lib/domain';

// 카드 설명 블록 — 목록 카드(CampaignBrowser)와 홈 캐러셀 카드(FeaturedCampaignCarousel)가
// 공유한다. 두 카드는 마크업이 복제돼 있어서, 적어도 이 블록만은 한 곳에서 관리해
// 스펙이 갈라지지 않게 한다(docs/features.md는 둘을 한 스펙으로 규정한다).
//
// **두 줄 예산은 고정이다.** 원고료를 지급하는 캠페인(기자단·원고료 지급 체험단·PRO)은
// 제공 내역이 한 줄로 줄고 나머지 한 줄을 원고료가 가져갈 뿐, 블록 높이는 다른 카드와
// 같다. 카드들은 flex/grid stretch로 서로 높이를 맞추므로, 한 종류만 줄이 늘면 같은 줄의
// 형제 카드가 전부 같이 자라고 나머지 카드엔 빈 여백이 남는다.
//
// 그래서 두 <p> 사이에 gap·margin을 두지 않는다 — text-sm 두 줄(20px×2)이
// line-clamp-2와 정확히 같은 40px여야 한다.
export function CampaignCardSummary({
  campaign,
  className,
}: {
  campaign: Campaign;
  className?: string;
}) {
  const t = useTranslations();
  // 제공 내역이 비어 있으면 소개로 물러난다 — 카드가 빈 칸으로 남지 않게.
  const summary = campaign.benefitsSummary || campaign.intro;
  // 금액 줄은 원고료를 지급하는 캠페인 — 기자단, 그리고 「원고료 지급」을 고른 체험단·PRO
  // (2026-11-30 운영 요청: 체험단도 카드에서 금액이 보여야 한다). 컬럼이 nullable이라 가드한다.
  const fee =
    paysManuscriptFee(campaign.campaignType, campaign.paidArticleFee) && campaign.paidArticleFee
      ? campaign.paidArticleFee
      : undefined;

  if (fee === undefined) {
    return <p className={cn('text-muted-foreground line-clamp-2 text-sm', className)}>{summary}</p>;
  }

  return (
    <div className={className}>
      {/* 제공 내역이 먼저, 원고료가 그 아래다 — 카드에서는 금액을 헤드라인으로
          띄우지 않는다(상세 페이지는 반대로 「원고료」 섹션 본문 위에 얹는다). */}
      <p className="text-muted-foreground line-clamp-1 text-sm">{summary}</p>
      <p className="text-sm font-normal">
        {t('campaign.cardFee', { amount: formatPaidArticleFee(fee) })}
      </p>
    </div>
  );
}
