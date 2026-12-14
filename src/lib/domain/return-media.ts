// 리턴 콘텐츠 제출 시 함께 받는 **체험 사진·영상** (2026-09-16 담당부서 확인).
//
// 정산 서류(return-document.ts)와 나눠 둔 이유는 요구 주체가 정반대이기 때문이다:
//   · 정산 서류  — 기자단만. 대금이 나가므로 신분·계좌 확인이 필요하다.
//   · 체험 사진·영상 — **체험단 계열만**. 체험을 실제로 했다는 자료다.
// 기자단의 「상단 노출 이미지」는 이 칸이 아니라 links[i].captures(ReturnCapture)가
// 이미 담당한다 — 그쪽은 글 단위 증빙이고 필수, 이쪽은 제출 단위이고 선택이다.
//
// 저장 위치도 다르다: 영상이 섞이므로 5MB 버킷을 쓸 수 없어 return-experience-media
// 버킷을 따로 뒀다. 정산 서류 쪽 5MB 제한을 풀지 않으려는 것이 분리의 주된 이유다
// (그 제한이 신분증·통장의 방어선이기도 하다). 자세한 사정은 prisma/sql/storage_buckets.ts.

import { isPaidArticle, type CampaignType } from './campaign';

// ReturnContent.media(JSON 배열)의 원소. url이 아니라 비공개 버킷의 storage path를
// 담는다 — 열람 시점에 권한을 확인하고 짧은 서명 URL을 새로 발급한다.
//
// **종류 필드(docType 같은 것)를 두지 않는다** — mimeType이 곧 종류다(isVideoMedia).
// 정산 서류는 같은 파일이 동의서일 수도 통장일 수도 있어 태그가 필요했지만, 여기서는
// 파일 자체가 사진인지 영상인지 말해 준다.
export interface ReturnMedia {
  path: string;
  // 사용자가 올린 원본 파일명. 목록·다운로드에 그대로 쓴다.
  name: string;
  size: number;
  mimeType: string;
}

export const RETURN_MEDIA_IMAGE_LABEL = '체험 사진';
export const RETURN_MEDIA_VIDEO_LABEL = '체험 영상';

// 안내 문구. **길이와 용량을 둘 다 적는다** — 10초 4K 원본이 50MB에 닿는 비트레이트라
// "20초 이내"만 보고 찍은 영상이 용량에서 거부될 수 있다. 한쪽만 적으면 사용자는
// "길이는 맞는데 왜 안 되지"를 겪는다.
export const RETURN_MEDIA_IMAGE_HINT =
  '체험을 진행한 모습이 담긴 사진을 올려주세요. JPG·PNG·WebP·GIF, 장당 5MB 이하입니다.';
export const RETURN_MEDIA_VIDEO_HINT =
  '체험 현장을 담은 짧은 영상을 올려주세요. 20초 미만, 개당 50MB 이하입니다.';

// 종류별로 따로 센다. 담당부서 기준이 "영상 10개 미만"이라, 합계 상한 하나로 묶으면
// 영상을 채운 사람이 사진을 한 장도 넣지 못한다.
export const RETURN_MEDIA_IMAGE_MAX_COUNT = 10;
export const RETURN_MEDIA_VIDEO_MAX_COUNT = 10;

// 개당 용량 상한. 버킷 fileSizeLimit은 **둘 중 큰 값(영상)**으로 잡히므로, 사진의
// 5MB 제한은 스토리지가 아니라 이 검증이 지킨다.
export const RETURN_MEDIA_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const RETURN_MEDIA_IMAGE_MAX_LABEL = '5MB';
export const RETURN_MEDIA_VIDEO_MAX_BYTES = 50 * 1024 * 1024;
export const RETURN_MEDIA_VIDEO_MAX_LABEL = '50MB';

// 영상 길이 상한(초). 실제로 받는 영상이 10초 내외라 여유를 둔 값이다.
// **서버가 강제할 수 없다** — 아래 readVideoDuration 주석 참고.
export const RETURN_MEDIA_VIDEO_MAX_SECONDS = 20;

// HEIC(아이폰 기본 사진 포맷)는 넣지 않는다 — 브라우저 <img>가 렌더하지 못해 올려도
// 검수 화면에서 열리지 않는다. 기존 서류·캡쳐와 같은 정책이지만 사진을 받는 칸은
// 사용자가 실제로 부딪히는 자리라 힌트 문구에서 형식을 밝힌다.
export const RETURN_MEDIA_IMAGE_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

// quicktime = 아이폰이 찍는 .mov. 빼면 아이폰 사용자가 통째로 막힌다.
export const RETURN_MEDIA_VIDEO_MIME_TYPES: readonly string[] = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
] as const;

export const RETURN_MEDIA_MIME_TYPES: readonly string[] = [
  ...RETURN_MEDIA_IMAGE_MIME_TYPES,
  ...RETURN_MEDIA_VIDEO_MIME_TYPES,
];

export function isVideoMedia(mimeType: string): boolean {
  return RETURN_MEDIA_VIDEO_MIME_TYPES.includes(mimeType);
}

// 사진 칸·영상 칸이 **각자의** 검증을 쓴다. 하나로 합쳐 mimeType으로 분기하면 사진
// 칸에 영상을 실어 보내도 통과한다(<input accept>는 우회할 수 있다).
export function validateReturnMediaImage(file: { size: number; type: string }): string | null {
  if (file.size === 0) return '빈 파일입니다.';
  if (!RETURN_MEDIA_IMAGE_MIME_TYPES.includes(file.type)) {
    return 'JPG/PNG/WebP/GIF 형식만 업로드할 수 있습니다.';
  }
  if (file.size > RETURN_MEDIA_IMAGE_MAX_BYTES) {
    return `용량 초과 (${RETURN_MEDIA_IMAGE_MAX_LABEL} 이하만 가능)`;
  }
  return null;
}

export function validateReturnMediaVideo(file: { size: number; type: string }): string | null {
  if (file.size === 0) return '빈 파일입니다.';
  if (!RETURN_MEDIA_VIDEO_MIME_TYPES.includes(file.type)) {
    return 'MP4/MOV/WebM 형식만 업로드할 수 있습니다.';
  }
  if (file.size > RETURN_MEDIA_VIDEO_MAX_BYTES) {
    return `용량 초과 (${RETURN_MEDIA_VIDEO_MAX_LABEL} 이하만 가능)`;
  }
  return null;
}

// 다른 파서들과 같은 규약 — 한 원소라도 어긋나면 그것만 버리고 나머지는 살린다.
export function parseReturnMedia(raw: unknown): ReturnMedia[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is ReturnMedia => {
    if (typeof item !== 'object' || item === null) return false;
    const m = item as Record<string, unknown>;
    return (
      typeof m.path === 'string' &&
      typeof m.name === 'string' &&
      typeof m.size === 'number' &&
      typeof m.mimeType === 'string'
    );
  });
}

// 체험 사진·영상 칸을 그릴지 / 서버가 받을지. **유일한 판정처**다 —
// requiredReturnDocuments·returnCapturesRequired와 같은 규약으로, 폼과 서버가
// 이 함수 하나만 본다.
//
// 기자단을 제외하는 이유는 "필요 없어서"가 아니라 **이미 있어서**다: 그쪽이 요구하는
// 상단 노출 이미지는 links[i].captures가 담당한다. 양쪽을 다 열면 한 화면에 사진
// 칸이 둘이 되어 제출자도 검수자도 어느 쪽에 무엇을 넣어야 하는지 알 수 없다.
export function returnMediaAllowed(campaignType: CampaignType): boolean {
  return !isPaidArticle(campaignType);
}
