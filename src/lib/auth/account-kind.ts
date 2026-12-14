import { errorKind } from '@/lib/error-kind';
import { prisma } from '@/lib/prisma';

// 비밀번호가 없는 카카오 전용 계정에 비밀번호 변경·재설정을 막을 때 쓰는 안내(2026-12-02).
// 비밀번호를 여기서 만들게 두면 계정 통합(휴대폰 인증 + 로그인 이메일 지정)을 건너뛰고,
// 그 뒤로는 "이미 이메일 로그인이 있는 계정"으로 읽혀 정상 통합까지 막힌다.
export const KAKAO_ONLY_PASSWORD_MESSAGE =
  '카카오 로그인으로 가입한 계정이라 비밀번호가 없습니다. 이메일 로그인을 추가하려면 계정 통합을 이용해주세요.';

// auth 계정에 비밀번호(이메일/비번 로그인 수단)가 설정돼 있는지. 카카오 전용
// 계정은 encrypted_password가 비어 있어 false → 통합(이메일 로그인 추가) 대상.
// 조회 실패 시 안전측으로 true(통합 유도를 하지 않음)를 반환한다. Prisma는
// postgres 슈퍼유저라 auth 스키마를 raw 쿼리로 읽을 수 있다.
export async function hasPasswordLogin(userId: string): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<{ has: boolean }[]>`
      SELECT (encrypted_password IS NOT NULL AND encrypted_password <> '') AS has
      FROM auth.users WHERE id = ${userId}::uuid
    `;
    return rows[0]?.has ?? true;
  } catch (e) {
    console.error('[account-kind] hasPasswordLogin failed', { userId, kind: errorKind(e) });
    return true;
  }
}

// 현재 비밀번호가 맞는지. 비밀번호 변경 전에 본인 확인으로 쓴다(2026-12-02) — 세션만
// 있으면 새 비밀번호를 바로 걸 수 있어, 열어 둔 PC나 탈취한 쿠키로 비밀번호를 바꿔 원래
// 주인을 영구히 내쫓을 수 있었다.
//
// GoTrue에 로그인 요청(signInWithPassword)을 보내지 않고 DB의 bcrypt 해시와 직접
// 대조한다. 로그인 요청은 확인할 때마다 세션을 하나씩 새로 만들고(로그아웃으로 지우려다
// 범위를 잘못 주면 현재 세션까지 끊는다), 모든 요청이 서버 IP 하나에서 나가 GoTrue의
// IP 단위 제한을 사용자 전체가 나눠 쓰게 된다. crypt(입력, 저장된 해시)가 저장된 해시와
// 같으면 맞는 비밀번호다(Supabase는 extensions 스키마의 pgcrypto를 쓴다).
//
// 조회 실패는 false — 확인하지 못했으면 변경을 허용하지 않는다(fail-closed).
export async function verifyCurrentPassword(userId: string, password: string): Promise<boolean> {
  if (!password) return false;
  try {
    const rows = await prisma.$queryRaw<{ ok: boolean }[]>`
      SELECT (encrypted_password IS NOT NULL AND encrypted_password <> ''
              AND extensions.crypt(${password}, encrypted_password) = encrypted_password) AS ok
      FROM auth.users WHERE id = ${userId}::uuid
    `;
    return rows[0]?.ok ?? false;
  } catch (e) {
    console.error('[account-kind] verifyCurrentPassword failed', { userId, kind: errorKind(e) });
    return false;
  }
}
