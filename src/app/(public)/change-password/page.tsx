import { ChangePasswordView } from '@/components/ChangePasswordView';
import { getCurrentAuthUser, requireProfile } from '@/lib/auth';
import { hasPasswordLogin } from '@/lib/auth/account-kind';
import { mustChangePassword } from '@/lib/auth/password-flag';

// Used both by admin-provisioned brand accounts (middleware bounces them
// here until must_change_password clears) and as a normal self-service
// password rotation entry point (내 정보 → 비밀번호 변경).
//
// Kakao-only accounts have no password to change — they get a pointer to
// account linking instead of the form (changePasswordAction refuses them too).
export default async function ChangePasswordPage() {
  const profile = await requireProfile();
  const [hasPassword, authUser] = await Promise.all([
    hasPasswordLogin(profile.id),
    getCurrentAuthUser(),
  ]);
  return <ChangePasswordView hasPassword={hasPassword} forced={mustChangePassword(authUser)} />;
}
