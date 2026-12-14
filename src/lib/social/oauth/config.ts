// OAuth 활성 플래그 + provider별 client 자격증명 로딩. 데모 단계에서는
// SOCIAL_OAUTH_ENABLED가 'true'가 아니므로 연결 흐름 전체가 차단된다.

import type { SocialPlatform } from '@/lib/domain/social';

export interface OAuthClientConfig {
  clientId: string;
  clientSecret: string;
}

// 마스터 킬 스위치. 라우트 핸들러·통계 fetcher가 가장 먼저 확인한다.
export function isSocialOAuthEnabled(): boolean {
  return process.env.SOCIAL_OAUTH_ENABLED === 'true';
}

// platform → 환경변수 prefix. 예) youtube → YOUTUBE_OAUTH_CLIENT_ID / _SECRET.
const ENV_PREFIX: Record<SocialPlatform, string> = {
  blog: 'NAVER',
  instagram: 'INSTAGRAM',
  youtube: 'YOUTUBE',
};

// client id/secret이 둘 다 있으면 config, 아니면 null(미설정).
export function getProviderClientConfig(platform: SocialPlatform): OAuthClientConfig | null {
  const prefix = ENV_PREFIX[platform];
  const clientId = process.env[`${prefix}_OAUTH_CLIENT_ID`] ?? '';
  const clientSecret = process.env[`${prefix}_OAUTH_CLIENT_SECRET`] ?? '';
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}
