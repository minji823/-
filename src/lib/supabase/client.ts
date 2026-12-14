import { createBrowserClient } from '@supabase/ssr';

// 브라우저용 Supabase 클라이언트. URL/publishable key는 빌드에 인라인되지 않으므로
// (NEXT_PUBLIC_ 미사용), 루트 레이아웃이 런타임에 주입한 window.__ENV에서 읽는다.
export function createSupabaseBrowserClient() {
  const env = typeof window !== 'undefined' ? window.__ENV : undefined;
  if (!env?.supabaseUrl || !env?.supabasePublishableKey) {
    throw new Error('Supabase 런타임 환경변수가 주입되지 않았습니다 (window.__ENV).');
  }
  return createBrowserClient(env.supabaseUrl, env.supabasePublishableKey);
}
