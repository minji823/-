// 서명 업로드 URL에 파일을 직접 올린다. **클라이언트 전용.**
//
// fetch가 아니라 XHR을 쓰는 이유는 하나뿐이다: fetch는 업로드 진행률을 알려주지
// 않는다. 50MB 영상을 올리는 동안 표시가 없으면 사용자는 멈춘 것으로 읽고 새로고침
// 한다(그리고 처음부터 다시 올린다).
//
// supabase-js의 uploadToSignedUrl을 쓰지 않는 것도 같은 이유다 — 내부가 fetch다.
// 하는 일은 같다: 발급받은 URL에 PUT 한 번.

export async function putToSignedUrl(
  url: string,
  file: File,
  onProgress?: (ratio: number) => void,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    // 이 헤더가 없으면 스토리지가 application/octet-stream으로 저장해, 나중에 내려줄
    // 때 <img>·<video>가 아니라 다운로드로 처리된다.
    xhr.setRequestHeader('content-type', file.type);

    xhr.upload.onprogress = (e) => {
      // lengthComputable이 false인 구간이 있다 — 그때는 아무것도 보고하지 않는다
      // (0으로 보고하면 진행률이 뒤로 가는 것처럼 보인다).
      if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ ok: true });
        return;
      }
      // 스토리지 응답 본문을 그대로 보여주지 않는다 — 버킷 이름·정책이 드러난다.
      resolve({ ok: false, error: '업로드에 실패했습니다. 잠시 후 다시 시도해주세요.' });
    };
    // 네트워크 끊김·타임아웃. 현지 모바일 회선에서 실제로 자주 닿는 경로라 문구를
    // 원인에 맞춘다 — "다시 시도"가 실제로 해결책이다.
    xhr.onerror = () =>
      resolve({ ok: false, error: '네트워크 문제로 업로드가 중단됐습니다. 다시 시도해주세요.' });
    xhr.onabort = () => resolve({ ok: false, error: '업로드가 취소됐습니다.' });

    xhr.send(file);
  });
}
