// 탭·필터 같은 화면 선택 상태를 URL 쿼리에 미러링하는 헬퍼. 상세로 들어갔다
// 뒤로가기로 돌아왔을 때 선택이 복원되도록 하는 것이 목적이다.
//
// router.replace가 아니라 history.replaceState를 쓰는 이유: 클라이언트가 이미
// 로컬에서 다시 그리므로 서버 컴포넌트 재실행(=데이터 재조회)이 낭비다. Next가
// replaceState를 패치해두어 useSearchParams도 같이 동기화되고, 히스토리 엔트리를
// 늘리지 않으므로 뒤로가기 한 번이 탭이 아니라 직전 페이지로 간다.
//
// 값이 null이면 파라미터를 지운다 — 기본값(전체/기본 탭)은 URL에 남기지 않아
// 공유 링크가 지저분해지지 않게 한다. 나머지 파라미터(q 등)는 그대로 보존된다.
export function setQueryParams(updates: Record<string, string | null>) {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const qs = params.toString();
  const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  // **첫 인자는 반드시 null이다.** Next의 replaceState 패치는 넘겨받은 state에
  // `__NA`(자기가 만든 히스토리 엔트리 표식)가 있으면 "내부 호출이라 루프를 만들 수
  // 있다"고 보고 **즉시 원본으로 넘겨 라우터 동기화를 건너뛴다**
  // (next/dist/client/components/app-router.js). window.history.state를 그대로
  // 넘기면 거기 `__NA`가 들어 있어 주소창만 바뀌고 useSearchParams는 옛 값에 머문다 —
  // URL을 읽어 그리는 화면(CampaignBrowser의 필터·정렬)이 클릭에 반응하지 않는다.
  // null을 넘기면 Next가 copyNextJsInternalHistoryState로 내부 상태를 알아서 옮겨
  // 담으므로 잃는 것도 없다.
  window.history.replaceState(null, '', url);
}
