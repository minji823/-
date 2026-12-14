// 크로스 오리진 URL은 <a download>로 강제 다운로드가 되지 않는다 — 브라우저가
// download 속성을 무시하고 탭에서 열어버린다(Supabase 공개 버킷이 그렇다).
// 바이트를 직접 받아 Blob URL로 바꿔 내려준다. CSP connect-src가 *.supabase.co를
// 이미 허용하고 있어 추가 설정은 필요 없다.
//
// ZIP 일괄 다운로드는 의도적으로 만들지 않았다(의존성 추가 대비 이득이 작다) —
// 여러 장은 호출부가 순차로 부른다.
export async function downloadFile(url: string, filename: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download failed: ${response.status}`);
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    // Firefox는 문서에 붙어 있지 않은 앵커의 click()을 무시한다.
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // 즉시 해제하면 다운로드가 시작되기 전에 URL이 죽는 브라우저가 있어
    // 다음 태스크로 미룬다.
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
}

// 공개 버킷 URL에서 파일명을 뽑는다. 업로드 경로가 `{uuid}.{ext}`라 사람이 읽을
// 이름이 없어, 호출부가 준 접두사에 순번과 확장자를 붙여 만든다.
export function indexedFilename(url: string, prefix: string, index: number): string {
  const ext = url.split('.').pop()?.split('?')[0] ?? 'jpg';
  return `${prefix}-${index + 1}.${ext}`;
}
