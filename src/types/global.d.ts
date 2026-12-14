// 루트 레이아웃이 런타임에 주입하는 공개 환경값(supabase URL/publishable key).
// 브라우저 Supabase 클라이언트(supabase/client.ts)가 읽는다.
export {};

declare global {
  interface Window {
    __ENV?: {
      supabaseUrl: string;
      supabasePublishableKey: string;
    };
  }
}
