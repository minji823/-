// 휴대폰 번호 유틸. 'use server' 모듈(예: phone-verification.ts)에서는 sync
// 함수를 export 할 수 없어 별도 파일로 분리.

// 010-1234-5678 / 01012345678 / +821012345678 → 01012345678 형태로 정규화.
// 알리고는 하이픈 포함도 받지만 우리 DB에서는 형식 통일이 편하다. signupAction
// 등 모든 사용처에서 동일 규칙으로 정규화해야 중복 검사가 정확히 동작한다.
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  // +82 prefix → 0으로 치환
  if (digits.startsWith('82') && digits.length >= 11) {
    return '0' + digits.slice(2);
  }
  return digits;
}

// 010-XXXX-XXXX 형태만 허용 (가입 시 본인 인증이라 이동전화만).
export function isValidKoreanMobile(phone: string): boolean {
  return /^010\d{7,8}$/.test(phone);
}

// 01012345678 → 010-1234-5678 (표시용). 정규화 안 된 입력은 best-effort로
// 하이픈만 넣고, 휴대폰 패턴이 아니면 원본을 그대로 반환.
export function formatKoreanMobile(raw: string): string {
  const digits = normalizePhone(raw);
  const m = /^(010)(\d{3,4})(\d{4})$/.exec(digits);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : raw;
}
