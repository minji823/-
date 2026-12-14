// 인스타그램(Meta) OAuth 어댑터 — 골격만. 팔로워 수 수집은 Instagram Graph
// API로 가능하지만 실제 동작에는 provider 측 셋업이 더 필요하다:
//   1. Meta 앱 생성 + Instagram(또는 Facebook Login) 제품 추가
//   2. 비즈니스/크리에이터 계정만 follower_count 노출 (개인 계정 불가)
//   3. instagram_business_basic / instagram_manage_insights 권한 앱 심사 통과
//   4. 위 셋업 후 buildAuthorizeUrl/exchangeCode/fetchStats 구현
// 그 전까지는 호출 시 ProviderNotImplementedError로 명확히 막는다.

import type { SocialPlatform } from '@/lib/domain/social';

import { ProviderNotImplementedError, type SocialProviderAdapter } from './types';

const TODO = 'Meta 앱 + 비즈니스 계정 + 앱 심사(instagram_business_basic) 완료 후 구현 필요.';

export const instagramAdapter: SocialProviderAdapter = {
  platform: 'instagram' as SocialPlatform,

  buildAuthorizeUrl() {
    throw new ProviderNotImplementedError('instagram', TODO);
  },
  async exchangeCode() {
    throw new ProviderNotImplementedError('instagram', TODO);
  },
  async fetchAccount() {
    throw new ProviderNotImplementedError('instagram', TODO);
  },
  async fetchStats() {
    throw new ProviderNotImplementedError('instagram', TODO);
  },
};
