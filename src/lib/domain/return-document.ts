// 리턴 콘텐츠 제출 시 함께 받는 **정산 서류** (2026-08-10 회의). 기자단 캠페인은
// 실제로 대금이 나가므로 신분·계좌 확인 서류가 필요하다.
//
// 저장 위치는 **비공개 버킷 + 5분 서명 URL** — 신분증·통장 사본이 섞이는 자료라
// 공개 URL이 존재하면 안 된다. 1:1 문의 첨부(inquiry.ts)와 같은 규약이다.
//
// **상단 노출 캡쳐는 여기 없다.** 후기 URL이 여러 건이 되면서(2026-08-14) 캡쳐는
// "제출에 딸린 서류"가 아니라 "각 글에 딸린 증빙"이 됐다 — ReturnCapture로 승격해
// ReturnContent.links[i].captures에 담는다. 파일 규칙(버킷·용량·MIME·업로드 액션)만
// 서류와 공유한다.

import { isPaidArticle, type CampaignType, type PaidArticleKind } from './campaign';

export type ReturnDocumentType =
  | 'privacy_consent' // 개인정보활용동의서
  | 'id_card' // 신분증 사본
  | 'bank_book'; // 통장 사본

export const RETURN_DOCUMENT_LABEL: Record<ReturnDocumentType, string> = {
  privacy_consent: '개인정보활용동의서',
  id_card: '신분증 사본',
  bank_book: '통장 사본',
};

// 각 서류가 왜 필요한지 — 민감 자료를 요구하는 자리라 이유를 밝힌다.
export const RETURN_DOCUMENT_HINT: Record<ReturnDocumentType, string> = {
  privacy_consent: '위에서 양식을 내려받아 직접 서명한 뒤 사진 또는 PDF로 올려주세요.',
  id_card: '원고료 지급을 위한 신분 확인용입니다.',
  bank_book: '예금주와 계좌번호가 보이도록 올려주세요.',
};

// 서류 종류별 첨부 가능 개수. 종류마다 필요한 장수가 달라 상한도 다르다 —
// 동의서는 양식 1부, 신분증·통장은 앞뒤·여러 면. 폼이 이 값으로 추가 버튼을 잠그고,
// 제출 시 서버가 다시 센다.
export const RETURN_DOCUMENT_MAX_COUNT: Record<ReturnDocumentType, number> = {
  privacy_consent: 1,
  id_card: 2,
  bank_book: 2,
};

// 한국어 목적격 조사. 서류 이름이 받침으로 끝나는지에 따라 을/를이 갈리는데
// (`통장 사본을` vs `개인정보활용동의서를`) 안내·에러 문구를 라벨로 조립하므로
// 한 곳에서 처리한다. 한글 음절은 (코드 - 0xAC00) % 28 이 0이면 받침이 없다.
export function withObjectParticle(word: string): string {
  const last = word.trim().charCodeAt(word.trim().length - 1);
  const isHangulSyllable = last >= 0xac00 && last <= 0xd7a3;
  if (!isHangulSyllable) return `${word}을(를)`;
  return `${word}${(last - 0xac00) % 28 === 0 ? '를' : '을'}`;
}

// 개당 용량 상한. paid-article-documents 버킷의 fileSizeLimit과 같은 값이어야
// 한다 — 버킷이 먼저 거부하면 우리 에러 문구 대신 스토리지 에러가 뜬다.
export const RETURN_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const RETURN_DOCUMENT_MAX_LABEL = '5MB';

// 동의서·통장 사본은 스캔 PDF로 올리는 경우가 많아 이미지 외에 PDF를 허용한다.
// 버킷의 allowedMimeTypes와 같은 셋이어야 한다.
export const RETURN_DOCUMENT_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
] as const;

// ReturnContent.documents(JSON 배열)의 원소. url이 아니라 비공개 버킷의 storage
// path를 담는다 — 열람 시점에 권한을 확인하고 짧은 서명 URL을 새로 발급한다.
export interface ReturnDocument {
  path: string;
  // 사용자가 올린 원본 파일명. 목록에 그대로 보여준다.
  name: string;
  size: number;
  mimeType: string;
  docType: ReturnDocumentType;
}

// 업로드 전 클라이언트 1차 검사 + 서버 액션 2차 검사가 공유한다. 통과면 null,
// 아니면 사용자에게 그대로 보여줄 한국어 사유. (1:1 문의는 이 공유 검증을 만들지
// 않아 같은 규칙이 양쪽에 중복돼 있다 — 그 실수를 반복하지 않는다.)
export function validateReturnDocumentFile(file: { size: number; type: string }): string | null {
  if (file.size === 0) return '빈 파일입니다.';
  if (file.size > RETURN_DOCUMENT_MAX_BYTES) {
    return `용량 초과 (${RETURN_DOCUMENT_MAX_LABEL} 이하만 가능)`;
  }
  if (!RETURN_DOCUMENT_MIME_TYPES.includes(file.type)) {
    return 'JPG/PNG/WebP/GIF 또는 PDF 형식만 업로드할 수 있습니다.';
  }
  return null;
}

// Prisma의 Json 컬럼은 `unknown`으로 나온다. 스키마 없이 저장한 값이라 읽는 쪽에서
// 형태를 확인한다 — 한 원소라도 어긋나면 그것만 버리고 나머지는 살린다(서류 하나
// 때문에 지원내역 화면 전체가 죽는 편이 더 나쁘다).
export function parseReturnDocuments(raw: unknown): ReturnDocument[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is ReturnDocument => {
    if (typeof item !== 'object' || item === null) return false;
    const d = item as Record<string, unknown>;
    return (
      typeof d.path === 'string' &&
      typeof d.name === 'string' &&
      typeof d.size === 'number' &&
      typeof d.mimeType === 'string' &&
      typeof d.docType === 'string' &&
      d.docType in RETURN_DOCUMENT_LABEL
    );
  });
}

// 2026-08-10 회의 결정을 코드로. 정산 서류 3종은 **원고료를 지급하는 캠페인만** —
// 기자단, 그리고 「원고료 지급」을 고른 체험단·PRO(2026-11-27, paysManuscriptFee).
// 원고료 없는 체험단·이벤트·PRO는 대금 지급이 없으므로 아무 서류도 받지 않는다
// (개인정보 최소수집 원칙).
//
// 폼(무엇을 그릴지)과 서버(무엇이 채워졌는지)가 이 한 함수만 본다. 판정은 **제출
// 시점의 캠페인 설정**을 따른다 — 운영 중에 옵션을 켜면 그 뒤 제출부터 서류를 받고,
// 이미 제출된 리턴을 다시 받지는 않는다.
//
// 인자는 paysManuscriptFee의 답이다(application-state.ts의 전이 함수들과 같은 규약).
export function requiredReturnDocuments(paysFee: boolean): readonly ReturnDocumentType[] {
  if (!paysFee) return [];
  return ['privacy_consent', 'id_card', 'bank_book'];
}

// ── 상단 노출 캡쳐 ──────────────────────────────────────────────────────────
//
// 후기 URL마다 따로 받는다. 상단 노출은 **글 단위**로 판정되는 것이라 제출 전체에
// 캡쳐를 뭉뚱그리면 검수자가 어느 글의 증빙인지 알 수 없다.
//
// docType 같은 종류 필드가 없다 — links[i].captures에 들어 있다는 **위치가 곧
// 종류**다. 종류가 하나뿐인 배열에 종류 태그를 달면 파서가 검사할 게 늘 뿐이다.

// ReturnContent.links[i].captures의 원소. ReturnDocument와 같은 버킷·같은 경로
// 규칙을 쓰지만 docType이 없다.
export interface ReturnCapture {
  path: string;
  // 사용자가 올린 원본 파일명. 목록에 그대로 보여준다.
  name: string;
  size: number;
  mimeType: string;
}

export const RETURN_CAPTURE_LABEL = '상단 노출 캡쳐';
export const RETURN_CAPTURE_HINT =
  '지정 키워드로 검색해 이 글이 상단에 노출된 화면을 캡쳐해 올려주세요.';

// URL 한 건당 캡쳐 상한. 키워드가 여러 개여도 한 글의 노출 증빙은 두 장이면 충분하다.
export const RETURN_CAPTURE_MAX_COUNT = 2;

// 캡쳐 칸을 그릴지 / 서버가 받을지. 상단 노출형 기자단만 — 그 외 타입은 폼에 칸
// 자체가 없으므로 서버는 들어온 값을 버린다.
export function returnCapturesRequired(
  campaignType: CampaignType,
  paidArticleKind: PaidArticleKind | null | undefined,
): boolean {
  return isPaidArticle(campaignType) && paidArticleKind === 'top_exposure';
}

export function parseReturnCaptures(raw: unknown): ReturnCapture[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is ReturnCapture => {
    if (typeof item !== 'object' || item === null) return false;
    const c = item as Record<string, unknown>;
    return (
      typeof c.path === 'string' &&
      typeof c.name === 'string' &&
      typeof c.size === 'number' &&
      typeof c.mimeType === 'string'
    );
  });
}

// 저장된 JSON에서 **첨부 경로만** 긁어 온다. 위 파서들과 달리 형태를 따지지 않고
// `{ path: string }`이기만 하면 주워 담는다 — 일부러 관대하다.
//
// 쓰이는 자리가 "이 경로가 아직 참조 중인가"를 묻는 곳(고아 파일 정리·삭제 거부)
// 뿐이기 때문이다. 그 판정에서는 **모르면 남긴다**가 맞다: 스키마가 바뀌는 중에
// 파서가 못 알아본 원소 하나 때문에 제출된 신분증이 지워지면 복구할 방법이 없다.
// 표시용 파서(parseReturnDocuments)는 반대로 엄격해도 된다 — 최악이 "안 보인다"다.
export function attachmentPathsFromJson(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const paths: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const v = (item as Record<string, unknown>).path;
    if (typeof v === 'string' && v.length > 0) paths.push(v);
  }
  return paths;
}

// 개인정보활용동의서 빈 양식 (담당부서 전달, 2026년판). 인플루언서가 내려받아
// 작성·서명한 뒤 리턴 제출 시 다시 올린다. PDF 입력 필드(AcroForm)가 없는 문서라
// 출력·수기 작성 후 촬영/스캔해서 올리는 흐름이다.
//
// **경로는 ASCII로 고정한다.** 원본 파일명이 한글이었는데, macOS는 파일명을
// NFD(분해형)로 저장하고 조회할 때 정규화 차이를 무시해 로컬에서는 열린다. 반면
// 배포 대상 Linux는 바이트를 그대로 비교하므로, 코드에 NFC로 적은 경로가 커밋된
// NFD 파일과 매칭되지 않아 **프로덕션에서만 404**가 난다. 괄호·한글의 퍼센트
// 인코딩까지 겹치면 원인을 찾기 더 어렵다. 사람이 읽을 이름은 아래 다운로드
// 파일명으로 따로 내려준다.
export const PRIVACY_CONSENT_FORM_PATH = '/documents/privacy-consent-2026.pdf';

// 사용자가 받게 되는 파일명(<a download>). 양식이 해마다 갱신되면 이 값과 위
// 경로의 연도를 함께 올린다 — 경로에 연도를 두면 교체 시 캐시 문제도 없다.
export const PRIVACY_CONSENT_FORM_FILENAME = '캠페인허브_개인정보활용동의서_데모.pdf';

export const PRIVACY_CONSENT_FORM_AVAILABLE = true;
