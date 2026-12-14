// 고른 영상 파일의 길이를 **업로드 전에** 읽는다. 50MB를 다 올려보내고 나서
// 거부하면 현지 모바일 회선에서 몇 분을 버리게 된다.
//
// **이 검사는 안내용이고, 서버가 강제할 수 없다.** 서버는 파일 바이트를 받지 않고
// (클라이언트가 Supabase로 직접 올린다) 컨테이너 메타를 파싱할 수단도 없다. 실질
// 방어선은 용량 상한(RETURN_MEDIA_VIDEO_MAX_BYTES)과 버킷 fileSizeLimit이다.
// 나중에 "길이는 서버가 막는다"고 오해하면 우회 경로를 놓치므로 여기 적어 둔다.

// 길이를 초 단위로. 읽지 못하면 null — **막지 않는다**. 코덱을 브라우저가 몰라
// 메타데이터를 못 읽는 경우가 있는데, 그걸 거부로 처리하면 정상 파일이 반려된다
// (그런 파일도 용량 상한은 그대로 걸린다).
export async function readVideoDuration(file: File): Promise<number | null> {
  // createObjectURL로 만든 blob:을 <video>에 물린다 — CSP media-src에 blob:이
  // 들어 있어야 동작한다(next.config.ts).
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';

  try {
    return await new Promise<number | null>((resolve) => {
      // 메타데이터가 영영 오지 않는 파일이 있어 타임아웃을 둔다. 타임아웃도 null로
      // 끝내므로(= 통과) 사용자가 갇히지 않는다.
      const timer = setTimeout(() => finish(null), 5000);

      const finish = (value: number | null) => {
        clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        resolve(value);
      };

      video.onloadedmetadata = () => {
        const seconds = video.duration;
        // 스트리밍 컨테이너는 Infinity가 나오기도 한다 — 그건 모른다는 뜻이다.
        finish(Number.isFinite(seconds) && seconds > 0 ? seconds : null);
      };
      video.onerror = () => finish(null);

      video.src = url;
    });
  } finally {
    // 해제하지 않으면 탭이 살아 있는 동안 파일이 통째로 메모리에 남는다.
    URL.revokeObjectURL(url);
  }
}
