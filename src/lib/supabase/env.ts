// Supabase 환경변수 접근 — 전부 서버 런타임 값이다. NEXT_PUBLIC_ 접두사를 쓰지
// 않으므로 next build 시 클라이언트 번들에 인라인되지 않고, 컨테이너 런타임 env에서
// 읽힌다(단일 소스: 배포 환경의 .env). 따라서 빌드 타임 시크릿이 필요 없다.
//
// 브라우저(클라이언트 컴포넌트)는 process.env로 이 값을 읽을 수 없으므로, 루트
// 레이아웃이 런타임에 URL·publishable key만 window.__ENV로 주입한다(supabase/client.ts).
// 함수로 감싸 호출 시점에 읽는다 — 모듈 로드 시 상수로 굳히지 않아 런타임 해석을 보장.

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function getSupabaseUrl(): string {
  return required('SUPABASE_URL', process.env.SUPABASE_URL);
}

export function getSupabasePublishableKey(): string {
  return required('SUPABASE_PUBLISHABLE_KEY', process.env.SUPABASE_PUBLISHABLE_KEY);
}

// Bypasses RLS — server-only. Never import from a client component.
export function getSupabaseSecretKey(): string {
  return required('SUPABASE_SECRET_KEY', process.env.SUPABASE_SECRET_KEY);
}
