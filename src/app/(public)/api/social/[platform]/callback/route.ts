import { NextResponse, type NextRequest } from 'next/server';

import { getCurrentProfile } from '@/lib/auth';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '@/lib/domain/social';
import { publicUrl } from '@/lib/http/public-url';
import { saveConnection } from '@/lib/social/connections';
import { getSocialProvider, isSocialOAuthEnabled } from '@/lib/social/oauth';

// provider 동의 후 돌아오는 콜백. state(CSRF) 검증 → code 교환 → 계정 식별 →
// SocialConnection 저장(토큰 암호화). 성공/실패 모두 /me/profile로 되돌린다.

const STATE_COOKIE = 'social_oauth_state';

function parsePlatform(value: string): SocialPlatform | null {
  return (SOCIAL_PLATFORMS as readonly string[]).includes(value) ? (value as SocialPlatform) : null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ platform: string }> },
) {
  const platform = parsePlatform((await params).platform);
  if (!platform) {
    return NextResponse.json({ error: 'unknown_platform' }, { status: 404 });
  }

  const back = (error?: string) =>
    NextResponse.redirect(
      publicUrl(request, '/me/profile', error ? `?social_error=${error}` : '?social=connected'),
    );

  if (!isSocialOAuthEnabled()) return back('disabled');

  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.redirect(publicUrl(request, '/login'));
  if (profile.role !== 'influencer') return back('forbidden');

  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const cookieState = request.cookies.get(STATE_COOKIE)?.value ?? '';

  // state·platform 모두 쿠키와 일치해야 한다(CSRF + 경로 변조 방지).
  if (!code || !state || cookieState !== `${platform}:${state}`) {
    return back('state_mismatch');
  }

  const redirectUri = publicUrl(request, `/api/social/${platform}/callback`).toString();

  try {
    const provider = getSocialProvider(platform);
    const tokens = await provider.exchangeCode({ code, redirectUri });
    const account = await provider.fetchAccount(tokens);
    await saveConnection({ influencerId: profile.id, platform, account, tokens });
  } catch (e) {
    console.error('[social/callback] connect failed', { platform, error: (e as Error).message });
    return back('connect_failed');
  }

  const res = back();
  res.cookies.delete(STATE_COOKIE);
  return res;
}
