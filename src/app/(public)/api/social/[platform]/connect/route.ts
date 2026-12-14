import { randomBytes } from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';

import { getCurrentProfile } from '@/lib/auth';
import { SOCIAL_PLATFORMS, type SocialPlatform } from '@/lib/domain/social';
import { publicUrl } from '@/lib/http/public-url';
import { getSocialProvider, isSocialOAuthEnabled } from '@/lib/social/oauth';

// 인플루언서가 소셜 계정 OAuth 연결을 시작하는 진입점. provider 동의 화면으로
// 리다이렉트하며, CSRF 방지용 state를 httpOnly 쿠키에 저장한다(콜백에서 검증).
//
// SOCIAL_OAUTH_ENABLED가 켜져 있을 때만 동작 — 데모 단계에선 항상 안내 후
// 프로필로 되돌린다.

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

  if (!isSocialOAuthEnabled()) {
    return NextResponse.redirect(publicUrl(request, '/me/profile', '?social_error=disabled'));
  }

  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.redirect(publicUrl(request, '/login'));
  if (profile.role !== 'influencer') {
    return NextResponse.redirect(publicUrl(request, '/me/profile', '?social_error=forbidden'));
  }

  const redirectUri = publicUrl(request, `/api/social/${platform}/callback`).toString();
  const state = randomBytes(16).toString('hex');

  try {
    const authorizeUrl = getSocialProvider(platform).buildAuthorizeUrl({ redirectUri, state });
    const res = NextResponse.redirect(authorizeUrl);
    // platform을 함께 담아 콜백에서 경로 변조(다른 platform 콜백 재사용)도 막는다.
    res.cookies.set(STATE_COOKIE, `${platform}:${state}`, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    });
    return res;
  } catch {
    // provider 미설정(client 환경변수 없음)·미구현 등.
    return NextResponse.redirect(publicUrl(request, '/me/profile', '?social_error=unavailable'));
  }
}
