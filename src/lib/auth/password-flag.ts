import type { User } from '@supabase/supabase-js';

// 관리자가 발급한 임시 비밀번호로 들어온 계정인지. **app_metadata에서만 읽는다** — user_metadata는
// 사용자가 브라우저에서 supabase.auth.updateUser로 직접 지울 수 있어 강제 변경이 무의미해진다
// (2026-11 보안 검토). 쓰는 쪽은 createBrandAccountAction(설정)·changePasswordAction(해제)이고 둘 다
// secret key로 쓴다.
//
// 의존성 없는 파일로 둔다 — proxy.ts(미들웨어)와 서버 가드(session.ts)가 함께 쓰는데, session.ts를
// 미들웨어에서 import하면 Prisma까지 미들웨어 번들에 딸려 온다.
export const MUST_CHANGE_PASSWORD_KEY = 'must_change_password';

export function mustChangePassword(user: Pick<User, 'app_metadata'> | null): boolean {
  return user?.app_metadata?.[MUST_CHANGE_PASSWORD_KEY] === true;
}
