// 1:1 문의 도메인 모델. 본문은 평문 textarea (공지·FAQ는 BlockNote 사용).
// 답변은 한 문의당 1개라 inline 컬럼으로 관리한다.
//
// 답변 완료 판정은 `repliedAt`으로 한다(isInquiryAnswered) — replyBody가 아니다.
// 답변을 달지 않고 사유만 남겨 닫는 완료처리(resolution)가 있어서, replyBody를
// 기준으로 삼으면 완료처리한 문의가 영구히 미답변으로 집계된다.

// 2026-08-07 회의 확정 7종. 배열 순서가 곧 작성 폼 셀렉트의 노출 순서다.
export type InquiryCategory =
  | 'campaign_apply'
  | 'experience_use'
  | 'booking_change'
  | 'return_content'
  | 'payment'
  | 'account'
  | 'etc';

export const INQUIRY_CATEGORIES: readonly InquiryCategory[] = [
  'campaign_apply',
  'experience_use',
  'booking_change',
  'return_content',
  'payment',
  'account',
  'etc',
] as const;

// 어드민(한국어 전용) 화면용. 사용자 화면은 i18n `enums.inquiryCategory.*`.
export const INQUIRY_CATEGORY_LABEL: Record<InquiryCategory, string> = {
  campaign_apply: '캠페인 신청/선정',
  experience_use: '상품/체험 이용',
  booking_change: '예약 변경/취소',
  return_content: '콘텐츠 제출/가이드',
  payment: '원고료/정산',
  account: '계정/로그인',
  etc: '기타',
};

// 답변을 달지 않고 문의를 닫는 사유. 배열 순서가 곧 완료처리 다이얼로그의
// 노출 순서다.
export type InquiryResolution = 'duplicate' | 'answered_elsewhere' | 'other';

export const INQUIRY_RESOLUTIONS: readonly InquiryResolution[] = [
  'duplicate',
  'answered_elsewhere',
  'other',
] as const;

// 어드민(한국어 전용) 화면용. 사용자에게 보이는 문구는 이 라벨이 아니라
// i18n `support.inquiry.resolution.*`의 고정 안내문이다 — 어드민 내부 사유를
// 그대로 노출하면 "중복 문의" 같은 단어만 덜렁 보인다.
export const INQUIRY_RESOLUTION_LABEL: Record<InquiryResolution, string> = {
  duplicate: '중복 문의',
  answered_elsewhere: '별도 채널로 답변 완료',
  other: '기타',
};

// 고정 안내문만으로는 사용자가 상황을 알 수 없는 사유. 클라이언트에서 제출을
// 막고 서버에서도 다시 확인한다 — 같은 상수를 양쪽이 쓴다.
export const INQUIRY_RESOLUTIONS_REQUIRING_NOTE: readonly InquiryResolution[] = ['other'] as const;

export function inquiryResolutionRequiresNote(resolution: InquiryResolution): boolean {
  return INQUIRY_RESOLUTIONS_REQUIRING_NOTE.includes(resolution);
}

// 문의 1건에 붙일 수 있는 참고자료 수. 초과 선택은 클라이언트에서 경고하고
// 서버에서도 다시 막는다.
export const INQUIRY_ATTACHMENT_LIMIT = 3;

// 개당 용량 상한. 버킷(storage_buckets.ts)의 fileSizeLimit과 같은 값이어야
// 한다 — 버킷이 먼저 거부하면 우리 에러 문구 대신 스토리지 에러가 뜬다.
// 라벨은 안내·에러 문구에 끼워 넣는 표기라 바이트 값과 함께 고친다.
export const INQUIRY_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const INQUIRY_ATTACHMENT_MAX_LABEL = '5MB';

// 첨부로 받는 형식. 참고자료라 이미지 외에 PDF를 허용한다 — 예약 확인서·영수증이
// 대부분 PDF다. 버킷의 allowedMimeTypes와 같은 셋이어야 한다.
export const INQUIRY_ATTACHMENT_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
] as const;

// Inquiry.attachments(JSON 배열)의 원소. url이 아니라 비공개 버킷의 storage
// path를 담는다 — 열람 시점에 권한을 확인하고 짧은 서명 URL을 새로 발급한다.
export interface InquiryAttachment {
  path: string;
  // 사용자가 올린 원본 파일명. 다운로드 시 이 이름으로 내려준다.
  name: string;
  size: number;
  mimeType: string;
}

// Prisma의 Json 컬럼은 `unknown`으로 나온다. 스키마 없이 저장한 값이라 읽는
// 쪽에서 형태를 확인한다 — 한 원소라도 어긋나면 그것만 버리고 나머지는 살린다
// (첨부 하나 때문에 문의 화면 전체가 죽는 편이 더 나쁘다).
export function parseInquiryAttachments(raw: unknown): InquiryAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is InquiryAttachment => {
    if (typeof item !== 'object' || item === null) return false;
    const a = item as Record<string, unknown>;
    return (
      typeof a.path === 'string' &&
      typeof a.name === 'string' &&
      typeof a.size === 'number' &&
      typeof a.mimeType === 'string'
    );
  });
}

// 사람이 읽는 파일 크기. 첨부 목록 줄에만 쓰는 거라 소수 한 자리로 충분하다.
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

export interface Inquiry {
  id: string;
  authorId: string;
  category: InquiryCategory;
  title: string;
  body: string;
  // 제출 시 첨부한 참고자료. 서명 URL은 만료되므로 여기엔 path만 싣고, 화면이
  // 실제로 열 때 createInquiryAttachmentUrlAction으로 발급받는다.
  attachments: InquiryAttachment[];
  // 실제 답변 본문. 완료처리로 닫은 건은 비어 있고 resolution만 있다. UI에서는
  // 누가 답변했는지는 보여주지 않는다 (관리자 단위).
  replyBody?: string;
  // 완료처리 사유 + 어드민 메모. replyBody와 상호 배타.
  resolution?: InquiryResolution;
  resolutionNote?: string;
  // 문의가 닫힌 시각 — 실답변이든 완료처리든 여기가 채워진다. 답변 완료 판정의
  // 단일 기준(isInquiryAnswered).
  repliedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// 답변 완료 판정. 어드민·사용자 화면이 각자 replyBody를 보면 완료처리 건에서
// 서로 다른 상태를 그리므로 판정은 이 함수 하나로만 한다.
export function isInquiryAnswered(inquiry: Pick<Inquiry, 'repliedAt'>): boolean {
  return inquiry.repliedAt != null;
}
