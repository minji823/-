// SocialConnection 읽기/쓰기 (서버 전용). 토큰은 저장 직전 암호화하고 사용
// 직전 복호화한다 — 평문은 메모리에만 잠깐 존재한다. 통계 수집·연결 저장 모두
// SOCIAL_OAUTH_ENABLED 플래그 뒤에서만 동작한다.

import { Prisma } from '@prisma/client';

import { decryptSecret, encryptSecret } from '@/lib/crypto/secret-box';
import type { SocialPlatform } from '@/lib/domain/social';
import { prisma } from '@/lib/prisma';

import { isSocialOAuthEnabled } from './oauth/config';
import { getSocialProvider } from './oauth/index';
import {
  SocialOAuthDisabledError,
  type OAuthTokens,
  type SocialAccount,
  type SocialStats,
} from './oauth/types';

// OAuth 콜백에서 호출. 같은 (influencer, platform) 연결은 덮어쓴다(재연결).
export async function saveConnection(params: {
  influencerId: string;
  platform: SocialPlatform;
  account: SocialAccount;
  tokens: OAuthTokens;
}): Promise<void> {
  if (!isSocialOAuthEnabled()) throw new SocialOAuthDisabledError();
  const { influencerId, platform, account, tokens } = params;

  const data = {
    externalAccountId: account.externalAccountId,
    handle: account.handle,
    profileUrl: account.profileUrl,
    accessTokenEnc: encryptSecret(tokens.accessToken),
    refreshTokenEnc: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : null,
    tokenExpiresAt: tokens.expiresAt,
  };

  // FK 대상인 Influencer 행이 아직 없을 수 있다(신청·프로필 저장 전). 최소 행을
  // 먼저 보장한 뒤 연결을 upsert 한다.
  await prisma.$transaction(async (tx) => {
    await tx.influencer.upsert({
      where: { id: influencerId },
      create: { id: influencerId },
      update: {},
    });
    await tx.socialConnection.upsert({
      where: { influencerId_platform: { influencerId, platform } },
      create: { influencerId, platform, ...data },
      update: data,
    });
  });
}

// 저장된 연결의 통계를 provider API로 새로 받아 스냅샷을 갱신한다. 토큰 만료
// 시 refresh 로직은 provider 셋업 후 추가 (현 단계는 단발 호출).
export async function refreshSocialStats(connectionId: string): Promise<SocialStats> {
  if (!isSocialOAuthEnabled()) throw new SocialOAuthDisabledError();

  const conn = await prisma.socialConnection.findUnique({ where: { id: connectionId } });
  if (!conn) throw new Error('연결 정보를 찾을 수 없습니다.');
  if (!conn.accessTokenEnc) throw new Error('연결에 접근 토큰이 없습니다.');

  const tokens: OAuthTokens = {
    accessToken: decryptSecret(conn.accessTokenEnc),
    refreshToken: conn.refreshTokenEnc ? decryptSecret(conn.refreshTokenEnc) : null,
    expiresAt: conn.tokenExpiresAt,
  };

  const stats = await getSocialProvider(conn.platform).fetchStats(tokens);

  await prisma.socialConnection.update({
    where: { id: connectionId },
    data: {
      stats: stats as unknown as Prisma.InputJsonValue,
      statsFetchedAt: new Date(),
    },
  });
  return stats;
}
