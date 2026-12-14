// 가입 동의의 서버 측 검사. 동의를 받는 곳이 셋이라(이메일 가입 signupAction,
// 카카오 온보딩 completeOnboardingAction, 기가입자 모달 agreeToTermsAction)
// 검사를 한 곳에 모은다 — 항목이 늘 때 한 곳만 고치면 세 경로가 같이 따라온다.
//
// AgreementBlock의 REQUIRED와 이름이 맞아야 한다. 화면의 체크박스나 제출 버튼
// 비활성화는 방어선이 아니다.
const REQUIRED_FIELDS = ['agreeTerms', 'agreePrivacy', 'agreeAge'] as const;

export function hasAllRequiredConsents(formData: FormData): boolean {
  return REQUIRED_FIELDS.every((field) => formData.get(field) === '1');
}

// 선택 동의(마케팅 등)의 체크 여부. 없으면 false — 거부로 본다.
export function hasOptionalConsent(formData: FormData, field: string): boolean {
  return formData.get(field) === '1';
}
