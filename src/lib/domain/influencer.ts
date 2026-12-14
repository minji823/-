import type { VerifiedSocialMap } from './verified-social';

export interface InfluencerStats {
  blogVisitors?: number;
  blogIndex?: number;
  instagramFollowers?: number;
  avgViews?: number;
}

export interface Influencer {
  id: string;
  name: string;
  email: string;
  phone: string;
  // 세 채널 모두 선택 — 어떤 채널을 필수로 받을지는 캠페인(requiredSocials)이 결정.
  blogUrl?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  stats: InfluencerStats;
  // URL 기반으로 검증·수집한 플랫폼별 소셜 스냅샷 (있을 때만).
  verifiedSocials?: VerifiedSocialMap;
}
