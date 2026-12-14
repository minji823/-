'use server';

import { getCurrentAuthUser, requireProfile } from '@/lib/auth';
import {
  hasPasswordLogin,
  KAKAO_ONLY_PASSWORD_MESSAGE,
  verifyCurrentPassword,
} from '@/lib/auth/account-kind';
import { MUST_CHANGE_PASSWORD_KEY, mustChangePassword } from '@/lib/auth/password-flag';
import { isDemoAccountEmail } from '@/lib/demo-accounts';
import { createSupabaseSecretClient, createSupabaseServerClient } from '@/lib/supabase/server';

export type ChangePasswordResult = { ok: true } | { ok: false; error: string };

const MIN_PASSWORD_LENGTH = 8;

// Sets a new password on the current user and clears the must_change_password
// flag in app_metadata so the middleware stops bouncing them to
// /change-password. Used both by admin-provisioned brand accounts on their
// first login and by anyone who chooses to rotate their password.
//
// Two gates (2026-12-02):
//   - Only accounts that already have a password. A Kakao-only account that
//     called this got a password without going through account linking (phone
//     OTP + picking a login email). With a synthetic email that password can't
//     even be used, and the account then reads as "already has email login",
//     so the real linking flow refuses it afterwards.
//   - The current password must match. A session alone used to be enough, so
//     an unlocked browser or a stolen cookie could lock the owner out for good.
//     Brand accounts on a temporary password enter that temporary password.
export async function changePasswordAction(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<ChangePasswordResult> {
  const profile = await requireProfile();

  // The demo accounts are shared by every visitor — one visitor changing the
  // password would lock out everyone after them.
  if (isDemoAccountEmail(profile.email)) {
    return { ok: false, error: '데모 계정의 비밀번호는 변경할 수 없습니다.' };
  }
  if (!(await hasPasswordLogin(profile.id))) {
    return { ok: false, error: KAKAO_ONLY_PASSWORD_MESSAGE };
  }
  const { currentPassword, newPassword } = input;
  if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다.` };
  }
  if (!(await verifyCurrentPassword(profile.id, currentPassword))) {
    return { ok: false, error: '현재 비밀번호가 올바르지 않습니다.' };
  }
  if (newPassword === currentPassword) {
    return { ok: false, error: '현재 비밀번호와 다른 비밀번호를 입력해주세요.' };
  }

  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    return { ok: false, error: `비밀번호 변경에 실패했습니다: ${error.message}` };
  }

  // 강제 변경 표식은 app_metadata에 있어 사용자 세션으로는 지울 수 없다 — secret key로 해제한다
  // (lib/auth/password-flag.ts). 표식이 없는 일반 사용자는 건너뛴다.
  const authUser = await getCurrentAuthUser();
  if (mustChangePassword(authUser)) {
    const admin = createSupabaseSecretClient();
    const { error: flagError } = await admin.auth.admin.updateUserById(profile.id, {
      // GoTrue는 app_metadata를 키 단위로 병합하고 null 값은 키를 지운다.
      app_metadata: { [MUST_CHANGE_PASSWORD_KEY]: null },
    });
    if (flagError) {
      console.error('[change-password] clear flag failed', { userId: profile.id });
      return {
        ok: false,
        error: '비밀번호는 변경되었지만 처리를 마치지 못했습니다. 잠시 후 다시 시도해주세요.',
      };
    }
  }

  // Touch the profile so revalidations downstream of updated_at react.
  await import('@/lib/prisma').then(({ prisma }) =>
    prisma.profile.update({ where: { id: profile.id }, data: { updatedAt: new Date() } }),
  );

  return { ok: true };
}
