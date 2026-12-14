// OAuth 기반 소셜 계정 연결·통계 수집의 공통 타입과 provider 어댑터 인터페이스.
// 실제 흐름(연결 라우트, 통계 fetcher)은 SOCIAL_OAUTH_ENABLED 플래그로 데모
// 단계에서 비활성이며, provider별 구현은 ./youtube, ./instagram, ./naver 에 있다.

import type { SocialPlatform } from '@/lib/domain/social';

// provider가 발급한 OAuth 토큰. refreshToken은 미발급 시 null, expiresAt도
// provider에 따라 null일 수 있다. 저장 시 access/refresh는 암호화한다.
export interface OAuthTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
}

// provider에서 식별한 계정. externalAccountId는 안정적 식별자(채널 ID 등),
// handle/profileUrl은 표시용.
export interface SocialAccount {
  externalAccountId: string;
  handle: string | null;
  profileUrl: string | null;
}

// provider별 통계 스냅샷. kind로 구분되며 SocialConnection.stats(JSONB)에 그대로
// 저장된다. 네이버 블로그는 공개 통계 API가 없어 수치를 담지 않는다.
export interface YouTubeStats {
  kind: 'youtube';
  subscribers: number | null; // 채널이 숨김 처리하면 null
  views: number;
  videos: number;
}
export interface InstagramStats {
  kind: 'instagram';
  followers: number;
  mediaCount: number;
}
export interface BlogStats {
  kind: 'blog';
}
export type SocialStats = YouTubeStats | InstagramStats | BlogStats;

// provider 어댑터. 라우트 핸들러·통계 fetcher가 플랫폼에 무관하게 호출한다.
export interface SocialProviderAdapter {
  platform: SocialPlatform;
  // 동의 화면 URL 생성. state는 CSRF 방지 토큰(콜백에서 검증).
  buildAuthorizeUrl(params: { redirectUri: string; state: string }): string;
  // authorization code → 토큰 교환.
  exchangeCode(params: { code: string; redirectUri: string }): Promise<OAuthTokens>;
  // 토큰으로 계정 식별자 조회.
  fetchAccount(tokens: OAuthTokens): Promise<SocialAccount>;
  // 토큰으로 통계 스냅샷 조회.
  fetchStats(tokens: OAuthTokens): Promise<SocialStats>;
}

// SOCIAL_OAUTH_ENABLED가 false인데 흐름이 호출됐을 때.
export class SocialOAuthDisabledError extends Error {
  constructor() {
    super('소셜 OAuth 연동은 현재 비활성화되어 있습니다 (SOCIAL_OAUTH_ENABLED).');
    this.name = 'SocialOAuthDisabledError';
  }
}

// 플래그는 켜졌으나 해당 provider의 client id/secret 환경변수가 없을 때.
export class ProviderNotConfiguredError extends Error {
  constructor(platform: SocialPlatform) {
    super(`${platform} OAuth client 환경변수가 설정되지 않았습니다.`);
    this.name = 'ProviderNotConfiguredError';
  }
}

// 어댑터 골격만 있고 provider 측 셋업(앱 심사·비즈니스 계정 등)이 끝나지 않아
// 아직 구현되지 않은 메서드. IG/네이버 스텁이 사용.
export class ProviderNotImplementedError extends Error {
  constructor(platform: SocialPlatform, detail: string) {
    super(`${platform} OAuth: ${detail}`);
    this.name = 'ProviderNotImplementedError';
  }
}
