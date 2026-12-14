// 유튜브(Google) OAuth 어댑터. 표준 OAuth2 + YouTube Data API v3로 채널 소유
// 검증과 통계(구독자·조회수·영상 수)를 한 흐름에서 가져온다. 사용자가 동의로
// 직접 권한을 주는 방식이라 크롤링이 아니다.
//
// 사전 준비: Google Cloud 프로젝트 → OAuth 동의 화면 + OAuth client(웹) 생성,
// YouTube Data API v3 활성화. client id/secret을 YOUTUBE_OAUTH_CLIENT_ID/_SECRET에.

import type { SocialPlatform } from '@/lib/domain/social';

import { getProviderClientConfig } from './config';
import {
  ProviderNotConfiguredError,
  type OAuthTokens,
  type SocialAccount,
  type SocialProviderAdapter,
  type SocialStats,
} from './types';

const AUTHORIZE_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const CHANNELS_ENDPOINT = 'https://www.googleapis.com/youtube/v3/channels';
// 읽기 전용 — 채널 메타와 통계만 조회.
const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

function requireConfig() {
  const config = getProviderClientConfig('youtube');
  if (!config) throw new ProviderNotConfiguredError('youtube');
  return config;
}

export const youtubeAdapter: SocialProviderAdapter = {
  platform: 'youtube' as SocialPlatform,

  buildAuthorizeUrl({ redirectUri, state }) {
    const { clientId } = requireConfig();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPE,
      // refresh token을 받으려면 offline + consent 강제.
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return `${AUTHORIZE_ENDPOINT}?${params.toString()}`;
  },

  async exchangeCode({ code, redirectUri }) {
    const { clientId, clientSecret } = requireConfig();
    const res = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Google 토큰 교환 실패 (${res.status})`);
    const data = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? null,
      expiresAt: data.expires_in ? new Date(Date.now() + data.expires_in * 1000) : null,
    };
  },

  async fetchAccount(tokens) {
    const channel = await fetchOwnChannel(tokens);
    const handle = channel.snippet?.customUrl ?? null;
    return {
      externalAccountId: channel.id,
      handle,
      profileUrl: handle
        ? `https://www.youtube.com/${handle.startsWith('@') ? handle : `@${handle}`}`
        : `https://www.youtube.com/channel/${channel.id}`,
    } satisfies SocialAccount;
  },

  async fetchStats(tokens) {
    const channel = await fetchOwnChannel(tokens);
    const s = channel.statistics;
    return {
      kind: 'youtube',
      // hiddenSubscriberCount면 subscriberCount가 비어 있다 → null.
      subscribers: s?.hiddenSubscriberCount ? null : Number(s?.subscriberCount ?? 0),
      views: Number(s?.viewCount ?? 0),
      videos: Number(s?.videoCount ?? 0),
    } satisfies SocialStats;
  },
};

interface ChannelResource {
  id: string;
  snippet?: { customUrl?: string };
  statistics?: {
    viewCount?: string;
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    videoCount?: string;
  };
}

// mine=true → 토큰 소유자의 채널. 동의한 사용자에게 채널이 없으면 빈 배열.
async function fetchOwnChannel(tokens: OAuthTokens): Promise<ChannelResource> {
  const params = new URLSearchParams({ part: 'snippet,statistics', mine: 'true' });
  const res = await fetch(`${CHANNELS_ENDPOINT}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`YouTube 채널 조회 실패 (${res.status})`);
  const data = (await res.json()) as { items?: ChannelResource[] };
  const channel = data.items?.[0];
  if (!channel) throw new Error('연결한 Google 계정에 유튜브 채널이 없습니다.');
  return channel;
}
