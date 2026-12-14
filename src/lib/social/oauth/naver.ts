// 네이버 블로그 OAuth 어댑터 — 골격만. 네이버 로그인(OAuth2)은 본인 프로필
// 식별까지는 가능하지만, 블로그 방문자/이웃 수를 주는 공개 통계 API가 없다.
// 따라서 통계 수집 대상이 아니며(블로그 실재 검증은 RSS — src/lib/naver-blog.ts),
// 연결 흐름을 켜더라도 fetchStats는 의미 있는 수치를 못 준다.
//
// 소유 검증용 로그인 연동이 필요해지면 buildAuthorizeUrl/exchangeCode/
// fetchAccount를 표준 네이버 로그인 스펙으로 채우면 된다(client는 NAVER_OAUTH_*).

import type { SocialPlatform } from '@/lib/domain/social';

import { ProviderNotImplementedError, type SocialProviderAdapter } from './types';

const TODO_LOGIN = '네이버 로그인 연동(소유 검증)은 필요 시 구현. 데모 단계 비활성.';

export const naverAdapter: SocialProviderAdapter = {
  platform: 'blog' as SocialPlatform,

  buildAuthorizeUrl() {
    throw new ProviderNotImplementedError('blog', TODO_LOGIN);
  },
  async exchangeCode() {
    throw new ProviderNotImplementedError('blog', TODO_LOGIN);
  },
  async fetchAccount() {
    throw new ProviderNotImplementedError('blog', TODO_LOGIN);
  },
  async fetchStats() {
    throw new ProviderNotImplementedError(
      'blog',
      '네이버는 블로그 방문자/이웃 수 공개 API가 없어 OAuth로 통계를 수집할 수 없습니다.',
    );
  },
};
