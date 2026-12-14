// provider 어댑터 레지스트리. 라우트 핸들러·통계 fetcher가 platform으로 조회.

import type { SocialPlatform } from '@/lib/domain/social';

import { instagramAdapter } from './instagram';
import { naverAdapter } from './naver';
import type { SocialProviderAdapter } from './types';
import { youtubeAdapter } from './youtube';

const ADAPTERS: Record<SocialPlatform, SocialProviderAdapter> = {
  blog: naverAdapter,
  instagram: instagramAdapter,
  youtube: youtubeAdapter,
};

export function getSocialProvider(platform: SocialPlatform): SocialProviderAdapter {
  return ADAPTERS[platform];
}

export * from './types';
export { isSocialOAuthEnabled } from './config';
