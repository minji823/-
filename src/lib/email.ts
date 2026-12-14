// 이메일 유틸. phone.ts와 같은 자리 — 'use server' 모듈에서는 sync 함수를
// export 할 수 없어 순수 함수는 이렇게 별도 파일로 둔다.

// 형식 검사만 한다. 실재·소유 검증이 아니다 — 최종 권위는 언제나
// auth.users(로그인 아이디) 또는 사람(연락 이메일)이다.
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(raw: string): boolean {
  return EMAIL_REGEX.test(raw.trim());
}

// 카카오 OAuth 가입자 중 이메일을 받지 못한 계정에 붙는 합성 주소.
// profile_sync_trigger.sql / ensureProfile이 `oauth-<uuid>@...` 형태로 만든다.
// 실주소가 아니므로 화면에 그대로 노출하면 안 된다.
const SYNTH_EMAIL_DOMAIN = '@no-email.campaignhub.local';

export function isSyntheticEmail(email: string): boolean {
  return email.endsWith(SYNTH_EMAIL_DOMAIN);
}
