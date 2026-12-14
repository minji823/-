import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient, createSupabaseServerClient } from '@/lib/supabase/server';

// 카카오 OAuth는 사용자가 무엇을 결정하기도 전에 auth.users + profiles 행을
// 만든다(exchangeCodeForSession → ensureProfile). 그래서 "가입이 성립하지 않은"
// 미온보딩 계정이 실체로 남을 수 있고, 이 모듈이 그걸 되돌리는 단일 경로다.
// 사용처: 미가입 카카오 로그인, 재가입 제한, 통합 취소 — 전부 **사용자가 그 자리에서
// 결정한** 경우다. **시간이 지났다고 수거하지는 않는다**(docs/architecture.md
// 「orphan profile 점검」): 통합을 미룬 사람이 나중에 이어서 결정할 수 있어야 하고,
// 그 계정은 requireOnboarded로 열람 외 모든 기능이 막혀 있어 남아도 무해하다.
//
// 중요: public.profiles엔 auth.users로의 FK가 없어 deleteUser만 하면 profile
// row가 남는다(orphan). 그 orphan이 email UNIQUE(profiles_email_key)를 점유해
// 다음 가입 시 트리거 INSERT가 충돌 → GoTrue "Database error saving new user"를
// 던진다. 그래서 profile을 먼저 지우고(탈퇴 프로필 deletedAt은 건드리지 않음),
// 그다음 auth 유저를 지워 카카오 identity를 반환한다.
async function discardFreshOAuthUser(userId: string): Promise<void> {
  try {
    await prisma.profile.deleteMany({ where: { id: userId, deletedAt: null } });
  } catch (e) {
    console.error('[fresh-oauth] profile cleanup failed', { userId, error: e });
  }
  try {
    const admin = createSupabaseSecretClient();
    await admin.auth.admin.deleteUser(userId);
  } catch (e) {
    console.error('[fresh-oauth] auth user cleanup failed', { userId, error: e });
  }
}

// 위 정리 + 현재 세션 로그아웃. 지우려는 계정으로 본인이 로그인해 있는 경로용
// (콜백·통합 취소). 세션을 먼저 끊어 삭제된 계정의 쿠키가 남지 않게 한다.
export async function discardFreshOAuthSession(userId: string): Promise<void> {
  const supabase = await createSupabaseServerClient();
  try {
    await supabase.auth.signOut();
  } catch {
    // 이미 무효한 세션일 수 있음 — 무시.
  }
  await discardFreshOAuthUser(userId);
}
