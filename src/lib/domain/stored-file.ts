// 비공개 버킷에 올린 파일의 메타데이터(경로·원본 이름·크기·형식) — 신청 답변 첨부,
// 이용 정보 파일, 문의 첨부, 리턴 서류·캡쳐·체험 사진·영상이 모두 이 모양을 JSON
// 컬럼에 담는다.
//
// **저장 직전에 이 함수로 다시 만든다.** 업로드 액션이 돌려준 객체를 클라이언트가
// 제출 때 그대로 되돌려 보내는 구조라, 직접 호출하면 무엇이든 실을 수 있다:
//   - size에 문자열·소수·1e30 → 월간 보관량 크론(storage-watch)의 `::bigint` 캐스트가
//     깨져 알림이 멈춘다. 음수면 합계가 줄어든다.
//   - 정의에 없는 키 → JSON 컬럼에 그대로 쌓인다.
//   - 아주 긴 name → 화면·다운로드 파일명으로 그대로 나간다.
// 모양이 틀린 원소는 버린다(표시용 파서들과 같은 "깨진 것만 버린다" 규약). 필수
// 첨부라면 호출부의 개수 검사가 "첨부해주세요"로 돌려보낸다.

export interface StoredFileMeta {
  path: string;
  name: string;
  size: number;
  mimeType: string;
}

// 원본 파일명 상한. 대부분의 파일시스템이 255바이트에서 자르므로 그 이상은 의미가 없다.
export const STORED_FILE_NAME_MAX = 255;
// RFC 6838의 type/subtype 각 127자 상한을 넉넉히 덮는다.
const MIME_TYPE_MAX = 255;

export function sanitizeStoredFile(raw: unknown): StoredFileMeta | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const f = raw as Record<string, unknown>;
  if (typeof f.path !== 'string' || f.path === '') return null;
  if (typeof f.size !== 'number' || !Number.isSafeInteger(f.size) || f.size < 0) return null;
  if (typeof f.mimeType !== 'string' || f.mimeType.length > MIME_TYPE_MAX) return null;
  if (typeof f.name !== 'string') return null;
  return {
    path: f.path,
    name: f.name.slice(0, STORED_FILE_NAME_MAX),
    size: f.size,
    mimeType: f.mimeType,
  };
}

// 배열 버전. 배열이 아니면 빈 배열.
export function sanitizeStoredFiles(raw: unknown): StoredFileMeta[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const file = sanitizeStoredFile(item);
    return file ? [file] : [];
  });
}

// ── 소유 경로 ───────────────────────────────────────────────────────────────
//
// 비공개 버킷의 경로 규칙은 `{소유자 프로필 id}/{uuid}` 하나다(업로드 액션들이 서버에서
// 만든다). 인가는 이 접두사로 하는데, **접두사만 보면 뚫린다** — Supabase Storage는 서명
// URL을 만들 때 `..`를 풀어서 `{내 id}/../{남 id}/{파일}`이 남의 파일을 연다(%2e%2e도 같다,
// 2026-12-01 개발 버킷에서 확인). 그래서 경로 모양 자체를 규칙 그대로로 못박는다:
// 두 번째 조각은 슬래시·퍼센트 없이 영숫자·`.`·`_`·`-`만, `.`으로 시작하지 않게.
const SAFE_STORAGE_PATH = /^[A-Za-z0-9-]+\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

export function isSafeStoragePath(path: string): boolean {
  return SAFE_STORAGE_PATH.test(path);
}

// 이 소유자의 폴더에 있는 정상 경로인지. 접두사 검사(`startsWith`)를 대신한다.
export function isOwnedStoragePath(path: string, ownerId: string): boolean {
  return isSafeStoragePath(path) && path.startsWith(`${ownerId}/`);
}
