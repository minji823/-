// 인플루언서 소셜 채널. Influencer가 URL을 보유하는 단위이자, 캠페인이 신청 시
// 필수로 받을 채널(Campaign.requiredSocials)을 고르는 단위. Prisma의
// SocialPlatform enum과 값이 일치한다.
export type SocialPlatform = 'blog' | 'instagram' | 'youtube';

export const SOCIAL_PLATFORMS: readonly SocialPlatform[] = [
  'blog',
  'instagram',
  'youtube',
] as const;

export const SOCIAL_PLATFORM_LABEL: Record<SocialPlatform, string> = {
  blog: '블로그',
  instagram: '인스타그램',
  youtube: '유튜브',
};
