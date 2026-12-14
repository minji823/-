'use client';

// 런타임 공개 env(supabase URL·publishable key)를 브라우저 전역에 심는다.
//
// 예전에는 루트 레이아웃이 `<script dangerouslySetInnerHTML>`로 넣었는데, 그러면
// router.refresh() 처럼 트리를 클라이언트에서 다시 렌더할 때마다 React가
// "Encountered a script tag while rendering React component" 경고를 낸다 —
// 클라이언트 렌더로 삽입된 인라인 스크립트는 브라우저가 실행하지 않기 때문이다.
// (최초 HTML 파싱 때 이미 실행됐으므로 동작에는 문제가 없었지만 콘솔이 계속 더러워진다.)
//
// 값을 props로 받아 대입하면 마크업이 아니라 데이터로 흐르므로 경고가 사라진다.
// 서버 렌더 시에는 window가 없어 아무것도 하지 않고, 하이드레이션 첫 렌더에서
// 대입된다 — createSupabaseBrowserClient()는 이벤트 핸들러·이펙트에서만 호출되므로
// 그보다 항상 늦다.
export function RuntimeEnv({ value }: { value: NonNullable<Window['__ENV']> }) {
  if (typeof window !== 'undefined') {
    window.__ENV = value;
  }
  return null;
}
