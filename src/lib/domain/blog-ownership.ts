// 네이버 블로그 소유권 인증 코드 관련 순수 헬퍼.

// 사용자에게 발급하는 인증 코드 접두사. 블로그 소개란/글에서 찾기 쉽도록 고정.
export const BLOG_OWNERSHIP_CODE_PREFIX = 'HUB-';

// 인증 코드 유효시간(발급 후 10분). 초과 시 만료 — 재발급 필요.
export const BLOG_OWNERSHIP_CODE_TTL_MS = 10 * 60 * 1000;

// 발급 시각 기준 코드 만료 여부.
export function isBlogCodeExpired(codeIssuedAt: Date | null | undefined, now: Date): boolean {
  if (!codeIssuedAt) return false;
  return now.getTime() - codeIssuedAt.getTime() > BLOG_OWNERSHIP_CODE_TTL_MS;
}

// 코드가 만료되는 시각. 화면이 남은 시간을 직접 세고, 지나면 스스로 발급 전
// 상태로 돌아가도록 **절대 시각**을 내려준다 — 서버가 "N분 남음"을 문자열로
// 만들어 보내면 페이지를 열어 둔 동안 그대로 굳는다.
export function blogCodeExpiresAt(codeIssuedAt: Date | null | undefined): Date | null {
  if (!codeIssuedAt) return null;
  return new Date(codeIssuedAt.getTime() + BLOG_OWNERSHIP_CODE_TTL_MS);
}

// 블로그 공개 텍스트(소개란·글 본문 등)에 인증 코드가 포함됐는지. 대소문자·공백을
// 무시해 사용자가 줄바꿈/공백을 끼워 넣어도 매칭되도록 한다.
export function blogTextContainsCode(text: string, code: string): boolean {
  const norm = (s: string) => s.toUpperCase().replace(/\s+/g, '');
  return norm(text).includes(norm(code));
}
