import type { EmailOtpType, User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

import { ensureProfile } from '@/lib/auth';
import { discardFreshOAuthSession } from '@/lib/auth/fresh-oauth';
import { PENDING_MERGE_KEY } from '@/lib/auth/pending-merge';
import { isRejoinBlocked } from '@/lib/auth/rejoin';
import { publicOrigin } from '@/lib/http/public-url';
import { safeRedirectPath } from '@/lib/http/safe-redirect';
import { LOCALE_COOKIE } from '@/lib/i18n/config';
import { isValidKoreanMobile, normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient, createSupabaseServerClient } from '@/lib/supabase/server';

// Handles every auth redirect that lands back on our app:
//   - OAuth code exchange (?code=...) from Kakao etc.
//   - Email confirmation OTP (?token_hash=...&type=signup|recovery|email_change)
//
// After a successful exchange, OAuth users whose profile isn't yet
// `onboarded` are sent to /onboarding to finish signing up; everyone else
// follows the `next` query param (or / by default).
//
// 로그인 화면과 회원가입 화면의 카카오 버튼은 **같은 동작**을 한다. 카카오는
// 로그인과 가입을 구분해 주지 않고(항상 302로 세션을 만들어 준다), 사용자도
// 자기가 이 서비스에 카카오로 가입했는지를 기억하지 못한다. 그래서 어느 쪽을
// 눌렀는지 묻지 않고 계정 존재 여부로만 가른다 — 기가입자는 로그인되고,
// 미가입자는 온보딩으로 이어진다. "가입되지 않은 계정입니다" 안내로 되돌려
// 반대쪽 버튼을 다시 누르게 하던 동작을 대체한다.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const origin = publicOrigin(request);
  const next = safeRedirectPath(searchParams.get('next'));
  // On a failed/aborted login, bounce back to /login but KEEP the intended
  // destination as ?redirect= — otherwise a retry (common in the Kakao in-app
  // browser) loses it and lands on home instead of the original target.
  const loginError = (code: string) =>
    NextResponse.redirect(
      `${origin}/login?error=${code}${next !== '/' ? `&redirect=${encodeURIComponent(next)}` : ''}`,
    );
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const supabase = await createSupabaseServerClient();

  let exchangeError: { message: string } | null = null;

  // OAuth exchange는 user 외에 session.provider_token (Kakao access token)
  // 까지 같이 반환한다. 이 토큰이 phone 가져오기에 필요해서 별도 변수에 저장.
  let kakaoAccessToken: string | null = null;

  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    exchangeError = error;
  } else if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    exchangeError = error;
    kakaoAccessToken = data?.session?.provider_token ?? null;
  } else {
    return loginError('missing_code');
  }

  if (exchangeError) {
    return loginError('auth_callback');
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    // Guarantee a profile exists (don't rely on the DB trigger alone) so the
    // session always resolves to a logged-in state on the destination page.
    const profile = await ensureProfile(user);

    // Restore the user's saved UI language into the cookie.
    if (profile) {
      (await cookies()).set(LOCALE_COOKIE, profile.locale, {
        path: '/',
        maxAge: 60 * 60 * 24 * 365,
        sameSite: 'lax',
      });
    }

    // 카카오 OAuth 진입 시 동의항목으로 받은 휴대폰 번호를 profile에 저장.
    // 가입 첫 진입이든 재로그인이든 매번 시도하지만, profile.phone이 비어있을
    // 때만 채우고 이미 값이 있으면 건드리지 않는다 (사용자가 직접 바꿨을 수도).
    if (profile && !profile.phone) {
      const sync = await syncKakaoPhone(user, kakaoAccessToken);

      // 최근 24시간 내 탈퇴한 번호 → 재가입 제한. 미온보딩 orphan은 완전 제거.
      if (sync.status === 'rejoin_blocked') {
        if (profile.onboarded) {
          await supabase.auth.signOut();
        } else {
          await discardFreshOAuthSession(user.id);
        }
        return loginError('rejoin_blocked');
      }

      // 다른 계정이 이미 같은 번호 사용 → 계정 통합 유도. 미온보딩 fresh 계정은
      // 온보딩에서 통합 여부를 묻는다(대상 번호를 app_metadata에 저장 — 사용자가
      // 쓸 수 없는 곳이어야 한다, lib/auth/pending-merge.ts). 이미 온보딩된
      // 계정(휴대폰만 비어있던 기존 계정)은 데이터 보존을 위해 기존 안내로 처리.
      if (sync.status === 'duplicate') {
        if (profile.onboarded) {
          await supabase.auth.signOut();
          return loginError('phone_in_use');
        }
        try {
          const admin = createSupabaseSecretClient();
          // GoTrue merges app_metadata keys, so provider/providers are kept.
          await admin.auth.admin.updateUserById(user.id, {
            app_metadata: { [PENDING_MERGE_KEY]: sync.phone },
          });
        } catch (e) {
          console.error('[auth/callback] set pending_merge failed', { userId: user.id, error: e });
        }
        return NextResponse.redirect(`${origin}/onboarding`);
      }
    }

    if (profile && !profile.onboarded) {
      // Preserve the intended destination across onboarding so first-time OAuth
      // signups also land on the page they were headed to (e.g. 알림톡 → /me).
      const onboarding =
        next !== '/' ? `/onboarding?next=${encodeURIComponent(next)}` : '/onboarding';
      return NextResponse.redirect(`${origin}${onboarding}`);
    }
  }

  return NextResponse.redirect(`${origin}${next}`);
}

// 카카오 OAuth 후 phone을 profile에 저장한다.
// Supabase Auth는 Kakao 응답의 `kakao_account.phone_number`를 user_metadata로
// 매핑해주지 않으므로 (phone_verified도 하드코딩 false), provider_token으로
// Kakao API를 직접 호출해 가져온다.
// Kakao는 "+82 10-1234-5678" 형태로 내려주므로 normalizePhone으로 통일.
//
// **번호의 출처는 카카오 API뿐이다.** 예전엔 토큰이 없을 때 user_metadata의
// phone/phone_number로 대신 채웠지만, user_metadata는 사용자가 직접 쓸 수 있다.
// 그 값이 profile.phone이 되거나(OTP 없는 번호 선점), duplicate로 판정돼 통합
// 대상을 정하면(남의 계정에 카카오 로그인을 붙이는 탈취) 안 된다. 번호를 못 받으면
// skipped — 번호 없는 계정은 신청 단계에서 번호를 받는다.
type PhoneSyncResult =
  | { status: 'updated' | 'skipped' | 'rejoin_blocked'; phone: string | null }
  | { status: 'duplicate'; phone: string };
async function syncKakaoPhone(
  user: User,
  kakaoAccessToken: string | null,
): Promise<PhoneSyncResult> {
  const rawPhone = kakaoAccessToken ? await fetchKakaoPhone(kakaoAccessToken) : null;
  if (!rawPhone) return { status: 'skipped', phone: null };

  const normalized = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(normalized)) return { status: 'skipped', phone: null };

  // 최근 24시간 내 탈퇴한 번호면 재가입 제한(예외 목록 번호는 통과). 탈퇴 계정은
  // phone이 tombstone(null)이라 아래 conflict 검사엔 걸리지 않으므로 별도 확인.
  if (await isRejoinBlocked(normalized)) return { status: 'rejoin_blocked', phone: normalized };

  const conflict = await prisma.profile.findFirst({
    where: { phone: normalized, NOT: { id: user.id } },
    select: { id: true },
  });
  if (conflict) return { status: 'duplicate', phone: normalized };

  await prisma.profile.update({
    where: { id: user.id },
    data: { phone: normalized },
  });
  return { status: 'updated', phone: normalized };
}

// Kakao 사용자 정보 API. phone_number scope가 동의돼 있으면 kakao_account에
// phone_number가 포함된다. 토큰이 만료됐거나 네트워크 오류면 null 반환 →
// 호출자가 fallback 처리.
async function fetchKakaoPhone(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch('https://kapi.kakao.com/v2/user/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      kakao_account?: { phone_number?: string };
    };
    return data.kakao_account?.phone_number ?? null;
  } catch {
    return null;
  }
}
