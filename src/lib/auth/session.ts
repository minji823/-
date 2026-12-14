import type { Campaign, Profile } from '@prisma/client';
import type { User } from '@supabase/supabase-js';
import { headers } from 'next/headers';
import { redirect, RedirectType } from 'next/navigation';
import { cache } from 'react';

import { mustChangePassword } from '@/lib/auth/password-flag';
import { safeRedirectPath } from '@/lib/http/safe-redirect';
import { prisma } from '@/lib/prisma';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Send an unauthenticated visitor to the login form, preserving the page they
// were trying to reach (via ?redirect=) so they can be returned there after
// logging in — e.g. a 알림톡 "마이페이지 바로가기" link opened in the Kakao
// in-app browser where the session isn't present. The intended path comes from
// the x-pathname header the middleware stamps (a Server Component can't read
// the current pathname otherwise). replace so the protected URL that triggered
// this doesn't linger in history.
async function redirectToLogin(): Promise<never> {
  const intended = safeRedirectPath((await headers()).get('x-pathname'), '');
  // Don't capture auth pages themselves (would loop / be pointless).
  const capture =
    !!intended &&
    !intended.startsWith('/login') &&
    !intended.startsWith('/signup') &&
    !intended.startsWith('/auth');
  redirect(
    capture ? `/login?redirect=${encodeURIComponent(intended)}` : '/login',
    RedirectType.replace,
  );
}

// cache()로 감싸 한 요청(렌더) 내에서 결과를 메모이즈한다. 레이아웃·페이지·여러
// require* 가드가 같은 요청에서 각각 호출해도 auth 조회·프로필 쿼리는 1회로
// 합쳐져 연결 풀 압력을 줄인다.
//
// Returns the auth user only — does not hit Postgres.
// For role checks always go through getCurrentProfile and the require* helpers.
export const getCurrentAuthUser = cache(async () => {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

// Client-safe projection of a Profile. `getCurrentProfile` / `require*` return
// the full Prisma row, which now carries admin-only columns (adminMemo,
// blacklist*, deleted*). Never pass the raw Profile across a Server→Client
// boundary — serialize through this first so those fields can't leak into the
// browser bundle (CLAUDE.md §DTO 직렬화 경계).
export type SessionProfile = Pick<
  Profile,
  'id' | 'email' | 'name' | 'phone' | 'role' | 'locale' | 'onboarded'
>;

export function toSessionProfile(profile: Profile | null): SessionProfile | null {
  if (!profile) return null;
  const { id, email, name, phone, role, locale, onboarded } = profile;
  return { id, email, name, phone, role, locale, onboarded };
}

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const user = await getCurrentAuthUser();
  if (!user) return null;
  const profile = await prisma.profile.findUnique({ where: { id: user.id } });
  // Self-heal: a valid session with no profile row would otherwise be treated
  // as logged-out (→ /login loop). Recreate it from the auth user.
  return profile ?? ensureProfile(user);
});

// Recreate a missing profile from the Supabase auth user. The
// on_auth_user_created trigger (prisma/sql/profile_sync_trigger.sql) is the
// primary path and creates the profile in the same transaction as the
// auth.users insert — but profiles can still go missing (trigger absent in an
// env, manual deletion, dev `migrate reset` wiping public.* while auth.*
// persists). Mirror the trigger's field resolution so login always "sticks".
// Existing profiles are never overwritten (update: {}) so user-edited data wins.
// A recreated admin/brand comes back as a plain influencer by design — restore
// the role with prisma/sql/create_admin.ts (or the brand admin screen).
export async function ensureProfile(user: User): Promise<Profile | null> {
  const resolvedEmail =
    user.email && user.email.length > 0
      ? user.email
      : `oauth-${user.id}@no-email.campaignhub.local`;
  const meta = user.user_metadata ?? {};
  const name =
    (typeof meta.name === 'string' && meta.name) ||
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.preferred_username === 'string' && meta.preferred_username) ||
    resolvedEmail.split('@')[0];
  // role / onboarded / phone are fixed, never read from user_metadata — the
  // user can write their own metadata (supabase.auth.updateUser from the
  // browser), so honoring `role` there would be a self-service admin grant.
  // Same rule as the trigger; see the header of profile_sync_trigger.sql.

  try {
    return await prisma.profile.upsert({
      where: { id: user.id },
      create: {
        id: user.id,
        email: resolvedEmail,
        name,
        phone: null,
        role: 'influencer',
        onboarded: false,
      },
      update: {},
    });
  } catch (e) {
    // Likely a concurrent create (unique race) — re-read and return whatever exists.
    // 에러 객체는 싣지 않는다 — 이 upsert의 create 인자에 email·name·phone이 들어 있고
    // Prisma 검증 에러는 그 값을 그대로 직렬화한다. 종류만 남긴다.
    console.error('[ensureProfile] upsert failed, re-reading', {
      userId: user.id,
      kind: e instanceof Error ? e.name : 'unknown',
    });
    return prisma.profile.findUnique({ where: { id: user.id } });
  }
}

export async function requireProfile(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) return redirectToLogin();
  return profile;
}

// 가입을 마치지 않은 계정을 온보딩(또는 계정 통합 결정)으로 되돌린다. `blocked=1`은
// "그냥 들른 것"과 "막혀서 온 것"을 구분해 온보딩 화면이 사유를 띄우게 하는 표식일
// 뿐, 권한 판단에는 쓰이지 않는다.
export function redirectToOnboarding(): never {
  redirect('/onboarding?blocked=1');
}

// 온보딩을 마치지 않은 계정은 아직 회원이 아니다. 카카오 OAuth는 사용자가 무엇을
// 결정하기도 전에 계정을 만들어 두므로(계정 통합 화면에서 이탈한 임시 계정 등),
// 회원 전용 화면·동작은 이 가드로 온보딩/통합 결정으로 되돌린다. 없으면 같은
// 사람이 통합을 건너뛰고 두 번째 계정을 굳힐 수 있다 — 그러면 매너 온도·24시간
// 재가입 제한을 우회하는 통로가 된다.
//
// 열람(캠페인 목록·상세·공지·FAQ)은 막지 않는다. 막는 것은 지원·고객센터·
// 마이페이지처럼 계정에 매이는 영역이다.
export async function requireOnboarded(): Promise<Profile> {
  const profile = await requireProfile();
  if (!profile.onboarded) redirectToOnboarding();
  return profile;
}

// Use at the top of every admin Server Component / Route Handler.
export async function requireAdmin(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) return redirectToLogin();
  if (profile.role !== 'admin') redirect('/');
  return profile;
}

// 임시 비밀번호 계정은 비밀번호를 바꾸기 전까지 업무 액션을 쓸 수 없다. proxy.ts가 페이지 이동은
// /change-password로 돌리지만, 서버 액션은 허용 경로(/change-password 자체)로 POST해도 실행되므로
// 가드에서 한 번 더 막는다. 이 표식은 입점사 계정 생성 때만 붙는다.
async function redirectIfPasswordChangeRequired(): Promise<void> {
  if (mustChangePassword(await getCurrentAuthUser())) {
    redirect('/change-password', RedirectType.replace);
  }
}

// Use at the top of brand-only routes (e.g. /brand/campaigns).
export async function requireBrand(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) return redirectToLogin();
  if (profile.role !== 'brand') redirect('/');
  await redirectIfPasswordChangeRequired();
  return profile;
}

// Use for routes accessible by either role — e.g. campaign approval workflow,
// applicant management. The caller is responsible for any per-row ownership
// check (see canManageCampaign below).
export async function requireAdminOrBrand(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) return redirectToLogin();
  if (profile.role !== 'admin' && profile.role !== 'brand') redirect('/');
  await redirectIfPasswordChangeRequired();
  return profile;
}

// Permission check used by any admin/brand action that mutates a campaign or
// its applications. Admins can manage anything; brands only their own.
export function canManageCampaign(
  profile: Pick<Profile, 'id' | 'role'>,
  campaign: Pick<Campaign, 'brandId'>,
): boolean {
  if (profile.role === 'admin') return true;
  if (profile.role === 'brand') return campaign.brandId === profile.id;
  return false;
}
