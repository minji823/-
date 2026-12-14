'use client';

import { DollarSign, Gift, Sparkles, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { SocialPlatformIcon } from '@/components/SocialPlatformIcon';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/components/ui/utils';
import {
  isPaidArticle,
  paysManuscriptFee,
  type Campaign,
  type CampaignType,
  type City,
  type PaidArticleKind,
  type Theme,
} from '@/lib/domain';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '@/lib/domain/social';

// 캠페인 유형 → lucide 아이콘. 카드·상세·캐러셀 유형 뱃지와 헤더 네비가 공유하는
// 단일 매핑 (예전엔 4개 파일에 중복 정의돼 있었다).
//
// pro는 null — 라벨이 "👑 PRO"라 이모지가 이미 아이콘 역할을 한다(2026-08-07
// 회의: 외부 표시는 이모지 포함). 왕관 lucide 아이콘을 같이 두면 왕관이 두 번
// 나온다. 소비자(뱃지·GNB·모바일 메뉴)는 null을 건너뛴다.
export const campaignTypeIcons: Record<CampaignType, LucideIcon | null> = {
  sponsorship: Gift,
  pro: null,
  paid_article: DollarSign,
  event: Sparkles,
};

// 카드 뱃지 크기. sm = 목록/상세 카드(text-xs, py 3px), lg = 홈 추천 캐러셀
// 카드(text-sm). 둘 다 rounded-full(pill) — Figma CampaignType/City/ThemeBadge와 동일.
type BadgeSize = 'sm' | 'lg';
const sizeClass = (size: BadgeSize) =>
  size === 'lg' ? 'rounded-full text-sm' : 'rounded-full py-[3px]';

// 캠페인 유형 뱃지 — 유형 아이콘 + 라벨. 마감 시 secondary(회색).
export function CampaignTypeBadge({
  type,
  size = 'sm',
  closed = false,
}: {
  type: CampaignType;
  size?: BadgeSize;
  closed?: boolean;
}) {
  const t = useTranslations();
  const Icon = campaignTypeIcons[type];
  return (
    <Badge variant={closed ? 'secondary' : 'default'} className={cn(sizeClass(size), 'gap-[6px]')}>
      {Icon && <Icon className="h-3 w-3" />}
      {t(`enums.campaignType.${type}`)}
    </Badge>
  );
}

// 기자단 종류 뱃지 — outline. 상단 노출형은 지정 키워드 검색 상단 노출이 지급
// 조건이라 신청 전에 알아야 하므로 상세 페이지에 노출한다. 유형 뱃지(기자단)
// 바로 옆에 붙어 한 덩어리로 읽힌다.
export function PaidArticleKindBadge({
  kind,
  size = 'sm',
}: {
  kind: PaidArticleKind;
  size?: BadgeSize;
}) {
  const t = useTranslations();
  return (
    <Badge variant="outline" className={cn(sizeClass(size))}>
      {t(`enums.paidArticleKind.${kind}`)}
    </Badge>
  );
}

// 「원고료」 라벨 — 원고료를 지급하는 체험단·PRO에만 붙는다(2026-11-27 운영 요청, 문구는 2026-11-30 「원고료 지급」에서 줄임).
// 체험 혜택에 원고료가 더해지는 캠페인이라 목록에서 바로 구분돼야 한다. 기자단은 유형
// 자체가 원고료 캠페인이라 붙이지 않는다(금액 줄은 둘 다 카드 설명에 있다). 해당하지 않으면
// 아무것도 그리지 않으므로 호출부는 조건 없이 놓는다.
export function ManuscriptFeeBadge({
  campaign,
  size = 'sm',
}: {
  campaign: Pick<Campaign, 'campaignType' | 'paidArticleFee'>;
  size?: BadgeSize;
}) {
  const t = useTranslations();
  if (isPaidArticle(campaign.campaignType)) return null;
  if (!paysManuscriptFee(campaign.campaignType, campaign.paidArticleFee)) return null;
  return (
    <Badge variant="outline" className={cn(sizeClass(size), 'gap-[6px]')}>
      <DollarSign className="h-3 w-3" />
      {t('campaign.feeBadge')}
    </Badge>
  );
}

// 도시 뱃지 — outline.
export function CityBadge({ city, size = 'sm' }: { city: City; size?: BadgeSize }) {
  const t = useTranslations();
  return (
    <Badge variant="outline" className={cn(sizeClass(size))}>
      {t(`enums.city.${city}`)}
    </Badge>
  );
}

// 테마 뱃지 — outline.
export function ThemeBadge({ theme, size = 'sm' }: { theme: Theme; size?: BadgeSize }) {
  const t = useTranslations();
  return (
    <Badge variant="outline" className={cn(sizeClass(size))}>
      {t(`enums.theme.${theme}`)}
    </Badge>
  );
}

// 캠페인이 요구하는 소셜 채널(Campaign.requiredSocials)을 브랜드 아이콘 줄로.
// 카드 썸네일 좌상단에 겹쳐 놓는 용도라 스스로 absolute 배치한다 — 부모(썸네일
// 래퍼)가 relative여야 한다. 순서는 저장 순서가 아니라 SOCIAL_PLATFORMS 정렬을
// 따른다(카드마다 아이콘 순서가 달라 보이지 않게).
export function RequiredSocialIcons({
  platforms,
  className,
}: {
  platforms: SocialPlatform[];
  className?: string;
}) {
  const t = useTranslations();
  const ordered = SOCIAL_PLATFORMS.filter((p) => platforms.includes(p));
  if (ordered.length === 0) return null;
  return (
    <div className={cn('absolute top-2 left-2 z-10 flex items-center gap-1', className)}>
      {ordered.map((platform) => (
        <span
          key={platform}
          // 사진 위에 얹히므로 아이콘 자체 라운드(25%)와 같은 rounded-md로 그림자를
          // 둘러 밝은 썸네일에서도 윤곽이 뜬다.
          className="rounded-md shadow-sm ring-1 ring-black/5"
          title={t(`enums.socialPlatform.${platform}`)}
        >
          <span className="sr-only">{t(`enums.socialPlatform.${platform}`)}</span>
          <SocialPlatformIcon platform={platform} className="block h-6 w-6" />
        </span>
      ))}
    </div>
  );
}
