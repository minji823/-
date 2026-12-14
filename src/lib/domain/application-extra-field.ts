// 캠페인별 신청 폼 커스텀 — 관리자가 정의하는 **추가 수집 필드**와 신청자의 **답변**.
//
// ─────────────────────────────────────────────────────────────────────────────
// 캠페인 표시 필드(campaign-extra-field.ts)와 결정적으로 다른 점: **정의에 안정적인
// id가 있다.** 답변이 정의를 참조하므로, 관리자가 신청이 들어온 뒤 필드를 추가하거나
// 순서를 바꿔도 기존 답변이 엉뚱한 질문에 붙지 않아야 한다. 표시 필드는 아무도
// 참조하지 않아서 id를 뺐지만 여기서는 필수다.
//
// 저장 위치
//   · 정의 → Campaign.extraApplicationFields (관리자가 캠페인 폼에서 작성)
//   · 답변 → Application.extraAnswers        (신청자가 신청 폼에서 입력)
//
// 답변은 **정의를 authority로** 읽는다. 관리자가 이미 답변이 있는 필드의 kind를 바꾸면
// 저장된 답변의 kind와 어긋나는데, 그 경우는 **미응답으로 취급**한다(억지로 변환하면
// 틀린 값이 맞는 것처럼 보인다 — 표시 필드에서 "기간인데 끝날짜가 깨졌으면 단일로
// 격하하지 않고 버린다"와 같은 판단).
// ─────────────────────────────────────────────────────────────────────────────

import type { LocalizedText } from '@/lib/i18n/config';

import type { LocalizedJsonText } from './campaign-extra-field';
import { isOwnedStoragePath, sanitizeStoredFile } from './stored-file';

// ── 필드 종류 ───────────────────────────────────────────────────────────────

export const EXTRA_APPLICATION_FIELD_KINDS = [
  'text',
  'textarea',
  'date',
  'date_range',
  'select',
  'file',
  'map_link',
] as const;
export type ExtraApplicationFieldKind = (typeof EXTRA_APPLICATION_FIELD_KINDS)[number];

export const EXTRA_APPLICATION_FIELD_KIND_LABEL: Record<ExtraApplicationFieldKind, string> = {
  text: '한 줄 텍스트',
  textarea: '여러 줄 텍스트',
  date: '단일 날짜',
  date_range: '기간',
  select: '드롭다운 선택',
  file: '파일 첨부',
  map_link: '구글맵 링크',
};

// ── 정의 (Campaign) ────────────────────────────────────────────────────────

export interface ExtraApplicationField {
  // 답변이 참조하는 안정적 식별자. 한 번 발급되면 바뀌지 않는다.
  id: string;
  kind: ExtraApplicationFieldKind;
  label: LocalizedJsonText;
  // 입력 아래 도움말. 없으면 키 자체가 없다.
  description?: LocalizedJsonText;
  required: boolean;
  // kind === 'select' 전용. 선택지 하나당 {ko,en,vi} 하나.
  options?: LocalizedJsonText[];
  // kind === 'file' 전용. 첨부 가능 개수(1..EXTRA_APPLICATION_FILE_MAX_COUNT).
  // options와 나란한 플랫 옵셔널로 둔다 — 지금 구조가 이미 "kind별 선택 키"를 그렇게
  // 표현하고, config:{} 중첩을 들이면 options만 밖에 남아 규약이 둘이 된다.
  maxFiles?: number;
}

// ── 답변 (Application) ─────────────────────────────────────────────────────

// kind를 답변에도 담는다 — 파서가 정의를 참조하지 않고 형태를 검사할 수 있어야 하고,
// 정의가 바뀌어 어긋난 답변을 감지할 수 있어야 한다(그 경우 미응답 취급).
// text와 textarea를 한 멤버로 묶지 않는다(`kind: 'text' | 'textarea'`) — 판별
// 프로퍼티가 리터럴 유니언이면 else 분기에서 좁히기가 끝까지 되지 않아 나머지 멤버에
// 없는 프로퍼티 접근이 타입 오류가 된다. 담는 값은 같아도 멤버는 따로 둔다.
export type ExtraApplicationAnswer =
  | { fieldId: string; kind: 'text'; text: string }
  | { fieldId: string; kind: 'textarea'; text: string }
  | { fieldId: string; kind: 'date'; date: string }
  | { fieldId: string; kind: 'date_range'; startAt: string; endAt: string }
  | {
      fieldId: string;
      kind: 'select';
      optionIndex: number;
      // 선택 당시 선택지 문구의 **스냅샷**. 관리자가 나중에 선택지를 고쳐도 "이 사람이
      // 무엇을 골랐는지"가 흐려지지 않게 한다(어드민 검토는 이 값을 보여준다).
      // optionIndex는 수정 폼이 다시 선택 상태를 만들 때만 쓴다.
      optionLabel: LocalizedJsonText;
    }
  | { fieldId: string; kind: 'file'; files: ExtraAnswerFile[] }
  // 구글맵 링크 — 담는 값은 text와 같은 자유 텍스트다(「OO호텔 로비 + 링크」처럼 메모를
  // 곁들여도 된다). 다른 것은 검증뿐이다: 구글맵 링크가 **포함**돼야 한다.
  | { fieldId: string; kind: 'map_link'; text: string };

// 첨부 파일 한 건. AttachmentField의 AttachmentFile과 **구조적으로 동일**하지만,
// 도메인이 클라이언트 컴포넌트를 import하지 않으려고 여기 따로 둔다
// (ReturnCapture와 같은 관계 — 그래서 AttachmentField<ExtraAnswerFile>이 그대로 성립한다).
//
// **URL이 아니라 비공개 버킷 경로**를 담는다. 열람은 서버가 권한을 확인한 뒤 발급하는
// 짧은 서명 URL로만 한다(createApplicationAttachmentUrlAction).
export interface ExtraAnswerFile {
  path: string;
  // 사용자가 올린 원본 파일명. 목록에 그대로 보여준다.
  name: string;
  size: number;
  mimeType: string;
}

// ── 상한 ────────────────────────────────────────────────────────────────────

// 신청 폼은 이미 연락처·소셜 3개·날짜·인원·동의 3개를 받는다. 여기에 열 개를 더
// 붙이면 폼이 상당히 길어지므로, 그 이상은 1:1 문의로 받는 게 맞다.
export const EXTRA_APPLICATION_FIELD_MAX = 10;
export const EXTRA_APPLICATION_LABEL_MAX_LENGTH = 60;
export const EXTRA_APPLICATION_DESCRIPTION_MAX_LENGTH = 200;

// 드롭다운 선택지. 1개짜리 드롭다운은 고를 게 없으므로 최소 2개.
export const EXTRA_APPLICATION_OPTION_MIN = 2;
export const EXTRA_APPLICATION_OPTION_MAX = 20;
export const EXTRA_APPLICATION_OPTION_MAX_LENGTH = 60;

// 답변 길이 — kind가 정한다. **Record<Kind, number>로 넓히지 말 것** — 길이 상한이
// 없는 kind(date·select·file)에 존재하지 않는 상한이 생긴다.
export const EXTRA_APPLICATION_ANSWER_MAX_LENGTH: Record<ExtraTextKind, number> = {
  text: 200,
  textarea: 2000,
  // PC 구글맵 주소(google.com/maps/place/…/data=…)는 수백 자가 흔하다. text의 200자로는
  // 링크 하나도 잘린다.
  map_link: 1000,
};

// ── 텍스트 계열 ─────────────────────────────────────────────────────────────

// 답이 자유 텍스트 하나인 kind. 입력·저장 형태(`text`)가 같고 검증만 다르다.
export type ExtraTextKind = 'text' | 'textarea' | 'map_link';

export function isExtraTextKind(kind: ExtraApplicationFieldKind): kind is ExtraTextKind {
  return kind === 'text' || kind === 'textarea' || kind === 'map_link';
}

// 저장된 답을 이 정의의 답으로 읽을 수 있는가. 원칙은 kind 일치다(파일 머리 주석).
//
// **예외: 구글맵 링크 ↔ 한 줄·여러 줄 텍스트.** 진행 중인 캠페인의 기존 「픽업 장소」
// 질문(text)을 운영자가 구글맵 링크로 바꾸는 것이 이 종류의 주 사용처다. 일치만
// 인정하면 그 순간 이미 받은 답이 전부 미응답으로 보인다 — 값은 같은 자유 텍스트라
// 변환할 것도, 틀린 값이 맞는 것처럼 보일 위험도 없다. 기존 답은 다시 검사하지 않고
// (표시·예약 기록은 그대로), 인플루언서가 수정·재제출할 때 링크 검사를 받는다.
// text ↔ textarea 사이는 이번 변경 범위가 아니라 예전 규칙(불일치 = 미응답)을 둔다.
export function answerFitsField(a: ExtraApplicationAnswer, f: ExtraApplicationField): boolean {
  if (a.kind === f.kind) return true;
  return (
    (a.kind === 'map_link' && isExtraTextKind(f.kind)) ||
    (f.kind === 'map_link' && isExtraTextKind(a.kind))
  );
}

// ── 구글맵 링크 ─────────────────────────────────────────────────────────────

// 인정하는 주소(운영 합의 2026-12-09):
//   · maps.app.goo.gl/…      — 휴대폰 구글맵 앱의 [공유] → [링크 복사]
//   · goo.gl/maps/…          — 예전 공유 링크
//   · maps.google.<tld>/…    — PC 구글맵(구 주소)
//   · google.<tld>/maps…     — PC 구글맵. 국가별 도메인(google.co.kr, google.com.vn 등) 포함
// 다른 지도(네이버·카카오·그랩 등)는 통과하지 않는다. **주소 형태만 본다** — 실제로
// 존재하는 장소인지는 확인하지 않는다(외부 호출 없이 클라이언트·서버가 같은 판정을 낸다).
// 스킴 없이 붙여 넣은 주소(maps.app.goo.gl/…)도 후보로 잡는다.
const URL_CANDIDATE_RE = /(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#][^\s]*)?/gi;
// google.com · google.co.kr · google.com.vn · google.de …
const GOOGLE_HOST_RE = /^(?:www\.)?google\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/;
const GOOGLE_MAPS_HOST_RE = /^maps\.google\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/;

function isGoogleMapsUrl(candidate: string): boolean {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  // 공유 링크는 뒤에 장소 코드가 붙어야 장소를 가리킨다 — 도메인만 있으면 빈 링크다.
  if (host === 'maps.app.goo.gl') return path.length > 1;
  if (host === 'goo.gl') return /^\/maps\/./i.test(path);
  if (GOOGLE_MAPS_HOST_RE.test(host)) return path.length > 1 || url.search.length > 1;
  if (GOOGLE_HOST_RE.test(host)) {
    if (/^\/maps\/./i.test(path)) return true;
    // google.com/maps?q=… 형태. 쿼리 없는 google.com/maps는 구글맵 첫 화면일 뿐이다.
    return /^\/maps\/?$/i.test(path) && url.search.length > 1;
  }
  return false;
}

// 후보 끝에 붙은 문장 부호·한글을 떼어 낸다. 「로비(https://maps.app.goo.gl/abc)」의 `)`,
// 「…/abc에서 픽업」의 `에서`, 문장 끝 `.`이 주소에 들어가면 판정은 통과해도 링크가
// 열리지 않는다(단축 코드가 달라진다). 주소 **중간**의 한글(디코딩된 PC 주소의 장소명)은
// 뒤에 ASCII가 이어지므로 건드리지 않는다. `)`는 짝이 안 맞을 때만 뗀다.
const TRAILING_JUNK_RE = /[^\x21-\x7e]|[.,;:!?'"\]}>]/;

function trimUrlCandidate(raw: string): string {
  let s = raw;
  for (;;) {
    const ch = s.at(-1);
    if (ch === undefined) return s;
    if (TRAILING_JUNK_RE.test(ch)) {
      s = s.slice(0, -1);
      continue;
    }
    if (ch === ')' && s.split(')').length > s.split('(').length) {
      s = s.slice(0, -1);
      continue;
    }
    return s;
  }
}

function urlCandidates(text: string): { raw: string; at: number }[] {
  return [...text.matchAll(URL_CANDIDATE_RE)].map((m) => ({
    raw: trimUrlCandidate(m[0]),
    at: m.index ?? 0,
  }));
}

// 텍스트 안에 구글맵 링크가 하나라도 있는가. 「포함」 기준이라 앞뒤 메모는 상관없다.
export function containsGoogleMapsLink(text: string): boolean {
  return urlCandidates(text).some((c) => isGoogleMapsUrl(c.raw));
}

// 표시용 — 글자는 그대로 두고 구글맵 링크 부분에만 href를 붙인다. 링크로 만드는 것은
// **검사를 통과한 구글맵 주소뿐**이다(임의 URL을 a 태그로 열지 않는다). 스킴 없이 적힌
// 주소는 https를 붙여 연다.
export interface MapLinkSegment {
  text: string;
  href?: string;
}

export function splitGoogleMapsLinks(text: string): MapLinkSegment[] {
  const out: MapLinkSegment[] = [];
  let last = 0;
  for (const { raw, at } of urlCandidates(text)) {
    if (!isGoogleMapsUrl(raw)) continue;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push({ text: raw, href: /^https?:\/\//i.test(raw) ? raw : `https://${raw}` });
    last = at + raw.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

// 구글맵 링크가 없을 때의 문구(서버·폼 하단 요약용 한국어). 입력란 아래 문구는
// 화면 언어를 따라야 해서 i18n 키(`campaign.mapLinkInvalid`)로 따로 둔다.
export const MAP_LINK_REQUIRED_MESSAGE = '구글맵 링크를 입력해 주세요.';

// ── 첨부 ────────────────────────────────────────────────────────────────────

// 필드 하나가 받을 수 있는 첨부 개수의 상한. 정의의 maxFiles가 이 범위로 clamp된다.
export const EXTRA_APPLICATION_FILE_DEFAULT_COUNT = 1;
export const EXTRA_APPLICATION_FILE_MAX_COUNT = 5;

// 개당 용량·형식. **application-attachments 버킷의 fileSizeLimit·allowedMimeTypes와
// 같은 값이어야 한다** — 버킷이 먼저 거부하면 우리 문구 대신 스토리지 에러가 뜬다.
export const EXTRA_ANSWER_FILE_MAX_BYTES = 5 * 1024 * 1024;
export const EXTRA_ANSWER_FILE_MAX_LABEL = '5MB';
export const EXTRA_ANSWER_FILE_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
] as const;

// 업로드 전 클라이언트 1차 검사 + 서버 액션 2차 검사가 공유한다. 통과면 null,
// 아니면 사용자에게 그대로 보여줄 한국어 사유 (validateReturnDocumentFile과 같은 계약).
export function validateExtraAnswerFile(file: { size: number; type: string }): string | null {
  if (file.size === 0) return '빈 파일입니다.';
  if (file.size > EXTRA_ANSWER_FILE_MAX_BYTES) {
    return `용량 초과 (${EXTRA_ANSWER_FILE_MAX_LABEL} 이하만 가능)`;
  }
  if (!EXTRA_ANSWER_FILE_MIME_TYPES.includes(file.type)) {
    return 'JPG/PNG/WebP/GIF 또는 PDF 형식만 업로드할 수 있습니다.';
  }
  return null;
}

// 이 필드가 받는 첨부 개수. 정의에 없거나 범위를 벗어나면 접는다.
export function extraFileLimit(f: ExtraApplicationField): number {
  const n = f.maxFiles ?? EXTRA_APPLICATION_FILE_DEFAULT_COUNT;
  return Math.min(Math.max(n, 1), EXTRA_APPLICATION_FILE_MAX_COUNT);
}

// ── 파싱 ────────────────────────────────────────────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// campaign-extra-field.ts의 같은 헬퍼와 형태가 같지만 그쪽은 모듈 내부 전용이다.
// 여기 복제해 두는 편이 두 관심사(표시 / 수집)를 독립적으로 고칠 수 있게 한다.
function parseLocalizedJsonText(raw: unknown): LocalizedJsonText | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.ko !== 'string' || v.ko.trim() === '') return null;
  return {
    ko: v.ko,
    en: typeof v.en === 'string' ? v.en : null,
    vi: typeof v.vi === 'string' ? v.vi : null,
  };
}

function isKind(v: unknown): v is ExtraApplicationFieldKind {
  return (EXTRA_APPLICATION_FIELD_KINDS as readonly unknown[]).includes(v);
}

// 첨부 원소 하나. **소유자 접두사는 검사하지 않는다** — 이 파서는 소유자를 모르는 채
// 호출된다(정의도 모른다). 소유 검증은 액션의 몫이다(retainOwnedExtraAnswerFiles).
// 저장 전 재조립과 같은 규칙(sanitizeStoredFile) — 이 파서가 신청·확정 액션의 입력도 받는다.
function parseExtraAnswerFile(raw: unknown): ExtraAnswerFile[] {
  const file = sanitizeStoredFile(raw);
  return file ? [file] : [];
}

// 정의 파싱. 원소 하나가 깨지면 그것만 버린다(parseReturnDocuments와 같은 규약) —
// 필드 하나 때문에 신청 폼 전체가 죽는 게 더 나쁘다.
//
// **id가 없거나 중복인 원소는 버린다.** 답변이 id로 붙으므로 중복 id를 허용하면 한
// 답변이 두 질문에 걸린다.
export function parseExtraApplicationFields(raw: unknown): ExtraApplicationField[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((item): ExtraApplicationField[] => {
    if (typeof item !== 'object' || item === null) return [];
    const f = item as Record<string, unknown>;
    if (typeof f.id !== 'string' || f.id.trim() === '' || seen.has(f.id)) return [];
    if (!isKind(f.kind)) return [];
    const label = parseLocalizedJsonText(f.label);
    if (!label) return [];

    let options: LocalizedJsonText[] | undefined;
    if (f.kind === 'select') {
      if (!Array.isArray(f.options)) return [];
      const parsed = f.options
        .map(parseLocalizedJsonText)
        .filter((o): o is LocalizedJsonText => o !== null);
      // 선택지가 하나도 남지 않으면 고를 게 없는 드롭다운이라 필드째 버린다.
      if (parsed.length === 0) return [];
      options = parsed;
    }

    // select와 **비대칭**이다: 선택지가 깨지면 고를 게 없어 필드째 버리지만,
    // maxFiles가 깨져도 질문 자체는 여전히 답할 수 있으므로 기본값으로 접는다.
    let maxFiles: number | undefined;
    if (f.kind === 'file') {
      const n =
        typeof f.maxFiles === 'number' && Number.isInteger(f.maxFiles)
          ? f.maxFiles
          : EXTRA_APPLICATION_FILE_DEFAULT_COUNT;
      maxFiles = Math.min(Math.max(n, 1), EXTRA_APPLICATION_FILE_MAX_COUNT);
    }

    seen.add(f.id);
    return [
      {
        id: f.id,
        kind: f.kind,
        label,
        description: parseLocalizedJsonText(f.description) ?? undefined,
        required: f.required === true,
        ...(options ? { options } : {}),
        ...(maxFiles !== undefined ? { maxFiles } : {}),
      },
    ];
  });
}

// 답변 파싱. 정의와의 정합성은 여기서 보지 않는다(정의를 모르는 채 호출될 수 있다) —
// 형태만 검사하고, 정의와 어긋나는지는 렌더·검증 단계가 resolveExtraAnswers로 판단한다.
export function parseExtraApplicationAnswers(raw: unknown): ExtraApplicationAnswer[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((item): ExtraApplicationAnswer[] => {
    if (typeof item !== 'object' || item === null) return [];
    const a = item as Record<string, unknown>;
    if (typeof a.fieldId !== 'string' || a.fieldId.trim() === '' || seen.has(a.fieldId)) return [];
    const push = (v: ExtraApplicationAnswer) => {
      seen.add(a.fieldId as string);
      return [v];
    };
    if (a.kind === 'text' || a.kind === 'textarea' || a.kind === 'map_link') {
      if (typeof a.text !== 'string' || a.text.trim() === '') return [];
      return push({ fieldId: a.fieldId, kind: a.kind, text: a.text });
    }
    if (a.kind === 'date') {
      if (typeof a.date !== 'string' || !DATE_RE.test(a.date)) return [];
      return push({ fieldId: a.fieldId, kind: 'date', date: a.date });
    }
    if (a.kind === 'date_range') {
      if (typeof a.startAt !== 'string' || !DATE_RE.test(a.startAt)) return [];
      if (typeof a.endAt !== 'string' || !DATE_RE.test(a.endAt)) return [];
      if (a.startAt > a.endAt) return [];
      return push({ fieldId: a.fieldId, kind: 'date_range', startAt: a.startAt, endAt: a.endAt });
    }
    if (a.kind === 'file') {
      if (!Array.isArray(a.files)) return [];
      const files = a.files.flatMap(parseExtraAnswerFile);
      // 빈 배열은 미응답이다 — 빈 답변 레코드를 남기지 않는 규약과 같다.
      if (files.length === 0) return [];
      return push({ fieldId: a.fieldId, kind: 'file', files });
    }
    if (a.kind === 'select') {
      const label = parseLocalizedJsonText(a.optionLabel);
      if (!label) return [];
      const idx =
        typeof a.optionIndex === 'number' && Number.isInteger(a.optionIndex) ? a.optionIndex : -1;
      if (idx < 0) return [];
      return push({ fieldId: a.fieldId, kind: 'select', optionIndex: idx, optionLabel: label });
    }
    return [];
  });
}

// ── 첨부 경로 ───────────────────────────────────────────────────────────────

// 답변 JSON에서 **첨부 경로만** 긁어 온다. 위 파서들과 달리 형태를 따지지 않고
// `{ path: string }`이기만 하면 주워 담는다 — 일부러 관대하다.
//
// 쓰이는 자리가 "이 경로가 아직 참조 중인가"를 묻는 곳(삭제 거부·서명 URL 부착 검사)
// 뿐이기 때문이다. 그 판정에서는 **모르면 남긴다**가 맞다: 스키마가 바뀌는 중에 파서가
// 못 알아본 원소 하나 때문에 제출된 파일이 지워지거나 안 열리면 복구할 방법이 없다.
// 표시용 파서는 반대로 엄격해도 된다(최악이 "안 보인다").
export function extraAnswerFilePathsFromJson(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const paths: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const files = (item as Record<string, unknown>).files;
    if (!Array.isArray(files)) continue;
    for (const file of files) {
      if (typeof file !== 'object' || file === null) continue;
      const path = (file as Record<string, unknown>).path;
      if (typeof path === 'string' && path !== '') paths.push(path);
    }
  }
  return paths;
}

// 소유자 폴더 밖의 파일을 버린다. 남으면 열리지도 않는 파일 이름만 저장돼 검수자를
// 오해시킨다(경로 규칙은 `{ownerProfileId}/{uuid}`).
//
// **owner는 언제나 그 지원건의 인플루언서다** — 관리자가 대신 올린 파일도 지원자
// 폴더에 들어가므로, 관리자 경로에서 profile.id를 넘기면 방금 올린 파일이 저장 직전에
// 조용히 버려진다.
export function retainOwnedExtraAnswerFiles(
  answers: readonly ExtraApplicationAnswer[],
  ownerId: string,
): ExtraApplicationAnswer[] {
  return answers.flatMap((a): ExtraApplicationAnswer[] => {
    if (a.kind !== 'file') return [a];
    const files = a.files.filter((f) => isOwnedStoragePath(f.path, ownerId));
    return files.length > 0 ? [{ ...a, files }] : [];
  });
}

// ── 선택지 ↔ 줄 단위 텍스트 ────────────────────────────────────────────────
//
// 어드민 폼은 선택지를 **로케일별 textarea에 한 줄 하나**로 받는다. 선택지마다
// ko/en/vi 입력 3개를 반복 렌더하면 카드 안에 접힘이 중첩되어 관리가 어려워진다.
// 대신 줄 수가 로케일 간 일치해야 한다는 규칙을 검증으로 명시한다.

export function optionLines(v: string): string[] {
  return v
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

export function optionsFromLines(v: LocalizedText): LocalizedJsonText[] {
  const ko = optionLines(v.ko);
  const en = optionLines(v.en ?? '');
  const vi = optionLines(v.vi ?? '');
  // ko 줄 수가 정본이다. en/vi가 짧으면 그 자리는 폴백(키 없음)으로 남는다.
  return ko.map((text, i) => {
    const out: LocalizedJsonText = { ko: text };
    if (en[i]) out.en = en[i];
    if (vi[i]) out.vi = vi[i];
    return out;
  });
}

export function optionsToLines(options: readonly LocalizedJsonText[]): LocalizedText {
  return {
    ko: options.map((o) => o.ko).join('\n'),
    en: options.every((o) => !o.en) ? '' : options.map((o) => o.en ?? '').join('\n'),
    vi: options.every((o) => !o.vi) ? '' : options.map((o) => o.vi ?? '').join('\n'),
  };
}

// ── 폼 입력 형태 ────────────────────────────────────────────────────────────

// 어드민 캠페인 폼이 다루는 한 행. 선택지는 줄 단위 텍스트로 들고 있다가 저장 시
// 배열로 바꾼다. id는 **저장된다**(답변이 참조하므로) — 표시 필드와 반대다.
export interface ExtraApplicationFieldInput {
  id: string;
  kind: ExtraApplicationFieldKind;
  label: LocalizedText;
  description: LocalizedText;
  required: boolean;
  // kind === 'select'일 때만 의미 있다. 다른 kind로 바꿔도 값은 유지해 되돌릴 수 있게 한다.
  optionsText: LocalizedText;
  // kind === 'file'일 때만 의미 있다. 위와 같은 이유로 kind를 바꿔도 유지한다.
  maxFiles: number;
}

const EMPTY: LocalizedText = { ko: '', en: '', vi: '' };

function toJson(v: LocalizedText): LocalizedJsonText {
  const out: LocalizedJsonText = { ko: v.ko.trim() };
  const en = v.en?.trim();
  const vi = v.vi?.trim();
  if (en) out.en = en;
  if (vi) out.vi = vi;
  return out;
}

const toText = (v: LocalizedJsonText): LocalizedText => ({
  ko: v.ko,
  en: v.en ?? '',
  vi: v.vi ?? '',
});

const blank = (v: LocalizedText) => !v.ko.trim() && !v.en?.trim() && !v.vi?.trim();

// 「추가」만 누르고 아무것도 안 채운 행을 조용히 버리는 필터. 클라이언트·서버가 공유한다.
//
// **maxFiles는 여기 넣지 않는다** — 숫자는 항상 값이 있어서 넣는 순간 모든 행이
// "안 빈 행"이 되고, 추가만 하고 안 채운 질문이 캠페인 저장을 막는다.
export function isExtraApplicationFieldBlank(r: ExtraApplicationFieldInput): boolean {
  return blank(r.label) && blank(r.description) && blank(r.optionsText);
}

export function toExtraApplicationFields(
  rows: readonly ExtraApplicationFieldInput[],
): ExtraApplicationField[] {
  return rows.map((r) => {
    const description = toJson(r.description);
    return {
      id: r.id,
      kind: r.kind,
      label: toJson(r.label),
      // 설명은 선택 — 비면 키를 아예 뺀다(빈 문자열을 저장할 이유가 없다).
      ...(description.ko ? { description } : {}),
      required: r.required,
      ...(r.kind === 'select' ? { options: optionsFromLines(r.optionsText) } : {}),
      ...(r.kind === 'file' ? { maxFiles: r.maxFiles } : {}),
    };
  });
}

export function toExtraApplicationFieldInput(f: ExtraApplicationField): ExtraApplicationFieldInput {
  return {
    id: f.id,
    kind: f.kind,
    label: toText(f.label),
    description: f.description ? toText(f.description) : { ...EMPTY },
    required: f.required,
    optionsText: f.options ? optionsToLines(f.options) : { ...EMPTY },
    maxFiles: f.maxFiles ?? EXTRA_APPLICATION_FILE_DEFAULT_COUNT,
  };
}

// ── 검증 (정의) ─────────────────────────────────────────────────────────────

const LOCALES = ['ko', 'en', 'vi'] as const;
const over = (v: LocalizedText, max: number) =>
  LOCALES.some((l) => (v[l]?.trim().length ?? 0) > max);

// 같은 형태를 신청 폼과 확정 폼이 함께 쓴다 — 다른 것은 개수 상한과 에러 문구의
// 이름뿐이라 그 둘만 파라미터로 받는다. 안 바꾸면 확정 창에서
// "신청 추가 필드 라벨은…"이 떠 관리자가 어느 창의 문제인지 못 찾는다.
export function validateExtraApplicationFields(
  rows: readonly ExtraApplicationFieldInput[],
  opts?: { noun?: string; max?: number },
): string | null {
  const noun = opts?.noun ?? '신청 추가 필드';
  const max = opts?.max ?? EXTRA_APPLICATION_FIELD_MAX;
  if (rows.length > max) {
    return `${noun}는 최대 ${max}개까지 등록할 수 있습니다.`;
  }
  const ids = new Set<string>();
  for (const [i, r] of rows.entries()) {
    const at = `${i + 1}번째 ${noun}`;
    if (!isKind(r.kind)) return `${at}의 종류가 올바르지 않습니다.`;
    if (!r.id.trim() || ids.has(r.id)) return `${at}의 식별자가 올바르지 않습니다.`;
    ids.add(r.id);
    if (!r.label.ko.trim()) return `${at}의 라벨(한국어)을 입력해주세요.`;
    if (over(r.label, EXTRA_APPLICATION_LABEL_MAX_LENGTH)) {
      return `${noun} 라벨은 ${EXTRA_APPLICATION_LABEL_MAX_LENGTH}자 이내로 입력해주세요.`;
    }
    if (over(r.description, EXTRA_APPLICATION_DESCRIPTION_MAX_LENGTH)) {
      return `${noun} 설명은 ${EXTRA_APPLICATION_DESCRIPTION_MAX_LENGTH}자 이내로 입력해주세요.`;
    }
    if (r.kind === 'select') {
      const ko = optionLines(r.optionsText.ko);
      if (ko.length < EXTRA_APPLICATION_OPTION_MIN) {
        return `${at}의 선택지를 ${EXTRA_APPLICATION_OPTION_MIN}개 이상 입력해주세요 (한 줄에 하나).`;
      }
      if (ko.length > EXTRA_APPLICATION_OPTION_MAX) {
        return `${at}의 선택지는 최대 ${EXTRA_APPLICATION_OPTION_MAX}개까지 입력할 수 있습니다.`;
      }
      if (ko.some((o) => o.length > EXTRA_APPLICATION_OPTION_MAX_LENGTH)) {
        return `${at}의 선택지는 각 ${EXTRA_APPLICATION_OPTION_MAX_LENGTH}자 이내로 입력해주세요.`;
      }
      // 줄 수가 로케일 간 어긋나면 어느 선택지의 번역인지 알 수 없다. 비워 두는 것은
      // 허용(전체 폴백)하고, 채웠다면 줄 수가 같아야 한다.
      for (const l of ['en', 'vi'] as const) {
        const lines = optionLines(r.optionsText[l] ?? '');
        if (lines.length > 0 && lines.length !== ko.length) {
          return `${at}의 선택지 줄 수가 한국어(${ko.length}개)와 다릅니다. 비워두면 한국어로 표시됩니다.`;
        }
      }
    }
  }
  return null;
}

// ── 답변 조립·검증 (신청 폼) ────────────────────────────────────────────────

// 신청 폼이 다루는 답변 초안. 필드 종류와 무관하게 한 모양이라 kind를 토글해도(관리자
// 쪽 이야기지만) 입력이 파괴되지 않고, 폼 state가 단순해진다.
export interface ExtraAnswerDraft {
  text: string; // text | textarea | map_link
  date: string; // date, date_range의 시작
  endDate: string; // date_range
  optionIndex: string; // select — Select 컴포넌트가 문자열을 다루므로 문자열로 보관
  // file — 업로드가 **이미 끝난** 메타데이터다(파일을 고르는 즉시 올린다).
  // 유니온으로 바꾸지 않는 이유는 위 주석과 같다: ExtraAnswerFields의 부분 갱신
  // patch(id, { text })가 성립하지 않게 된다. 배열이어도 문제없다 —
  // emptyExtraAnswerDraft()가 호출마다 새 배열을 만들어 참조 공유 사고가 없다.
  files: ExtraAnswerFile[];
}

export const emptyExtraAnswerDraft = (): ExtraAnswerDraft => ({
  text: '',
  date: '',
  endDate: '',
  optionIndex: '',
  files: [],
});

export type ExtraAnswerDrafts = Record<string, ExtraAnswerDraft>;

// 정의로부터 빈 초안 맵을 만든다. 편집 시에는 기존 답변으로 채운다.
export function extraAnswerDrafts(
  fields: readonly ExtraApplicationField[],
  answers: readonly ExtraApplicationAnswer[] = [],
): ExtraAnswerDrafts {
  const byId = new Map(answers.map((a) => [a.fieldId, a]));
  const out: ExtraAnswerDrafts = {};
  for (const f of fields) {
    const d = emptyExtraAnswerDraft();
    const a = byId.get(f.id);
    // 정의의 kind가 authority다 — 답변의 kind가 다르면(관리자가 종류를 바꿨다)
    // 미응답으로 시작한다. 억지로 변환하면 틀린 값이 맞는 것처럼 보인다.
    // 구글맵 링크 ↔ 텍스트만 예외로 이어 받는다(answerFitsField).
    if (a && answerFitsField(a, f)) {
      if (a.kind === 'text' || a.kind === 'textarea' || a.kind === 'map_link') d.text = a.text;
      else if (a.kind === 'date') d.date = a.date;
      else if (a.kind === 'date_range') {
        d.date = a.startAt;
        d.endDate = a.endAt;
      } else if (a.kind === 'file') d.files = a.files;
      else d.optionIndex = String(a.optionIndex);
    }
    out[f.id] = d;
  }
  return out;
}

// 초안 → 저장 형태. 미응답 필드는 아예 담지 않는다(빈 답변 레코드를 남기지 않는다).
export function toExtraApplicationAnswers(
  fields: readonly ExtraApplicationField[],
  drafts: ExtraAnswerDrafts,
): ExtraApplicationAnswer[] {
  return fields.flatMap((f): ExtraApplicationAnswer[] => {
    const d = drafts[f.id];
    if (!d) return [];
    if (f.kind === 'text' || f.kind === 'textarea' || f.kind === 'map_link') {
      const text = d.text.trim();
      return text ? [{ fieldId: f.id, kind: f.kind, text }] : [];
    }
    if (f.kind === 'date') {
      return DATE_RE.test(d.date) ? [{ fieldId: f.id, kind: 'date', date: d.date }] : [];
    }
    if (f.kind === 'date_range') {
      return DATE_RE.test(d.date) && DATE_RE.test(d.endDate)
        ? [{ fieldId: f.id, kind: 'date_range', startAt: d.date, endAt: d.endDate }]
        : [];
    }
    if (f.kind === 'file') {
      // select가 범위 밖 인덱스를 버리는 것과 같은 규약 — 상한을 넘는 분은 자른다.
      const files = d.files.slice(0, extraFileLimit(f));
      return files.length > 0 ? [{ fieldId: f.id, kind: 'file', files }] : [];
    }
    const idx = Number(d.optionIndex);
    const option = f.options?.[idx];
    return Number.isInteger(idx) && option
      ? [{ fieldId: f.id, kind: 'select', optionIndex: idx, optionLabel: option }]
      : [];
  });
}

// 신청·수정 시 서버·클라이언트가 공유하는 검증. 필수 미응답과 형식 오류를 잡는다.
// 라벨을 문구에 쓰려면 로케일 해석이 필요하므로 호출부가 해석 함수를 넘긴다 —
// domain 레이어가 i18n을 런타임 import하지 않는 구조를 지킨다.
// enforceRequired=false는 **관리자가 대신 채워 넣는 경로**용이다 — 전화로 일부만 받아
// 적는 게 실제 운영이라 부분 저장을 허용한다. 형식·길이·개수는 그대로 검사한다.
export function validateExtraApplicationAnswers(
  fields: readonly ExtraApplicationField[],
  drafts: ExtraAnswerDrafts,
  labelOf: (f: ExtraApplicationField) => string,
  opts?: { enforceRequired?: boolean },
): string | null {
  const enforceRequired = opts?.enforceRequired ?? true;
  for (const f of fields) {
    const d = drafts[f.id] ?? emptyExtraAnswerDraft();
    const name = labelOf(f);
    if (f.kind === 'text' || f.kind === 'textarea' || f.kind === 'map_link') {
      const text = d.text.trim();
      if (!text) {
        if (f.required && enforceRequired) return `${name}을(를) 입력해주세요.`;
        continue;
      }
      const max = EXTRA_APPLICATION_ANSWER_MAX_LENGTH[f.kind];
      if (text.length > max) return `${name}은(는) ${max}자 이내로 입력해주세요.`;
      // 관리자 대행 입력(enforceRequired=false)도 같은 검사를 받는다 — 필수가 아니라
      // 형식 검사라서다.
      if (f.kind === 'map_link' && !containsGoogleMapsLink(text)) {
        return `${name} — ${MAP_LINK_REQUIRED_MESSAGE}`;
      }
      continue;
    }
    if (f.kind === 'date') {
      if (!d.date) {
        if (f.required && enforceRequired) return `${name}을(를) 선택해주세요.`;
        continue;
      }
      if (!DATE_RE.test(d.date)) return `${name}의 날짜 형식이 올바르지 않습니다.`;
      continue;
    }
    if (f.kind === 'date_range') {
      if (!d.date && !d.endDate) {
        if (f.required && enforceRequired) return `${name}의 기간을 선택해주세요.`;
        continue;
      }
      if (!DATE_RE.test(d.date) || !DATE_RE.test(d.endDate)) {
        return `${name}은(는) 시작일과 종료일을 모두 선택해주세요.`;
      }
      if (d.date > d.endDate) return `${name}의 시작일이 종료일보다 늦을 수 없습니다.`;
      continue;
    }
    if (f.kind === 'file') {
      const limit = extraFileLimit(f);
      if (d.files.length === 0) {
        if (f.required && enforceRequired) return `${name}을(를) 첨부해주세요.`;
        continue;
      }
      if (d.files.length > limit) {
        return `${name}은(는) 최대 ${limit}개까지 첨부할 수 있습니다.`;
      }
      // 액션을 직접 호출해 상한을 우회하는 경로를 막는다 — 업로드 시점에도 검사하지만
      // 여기 오는 배열은 클라이언트가 조립한 것이다.
      for (const file of d.files) {
        const problem = validateExtraAnswerFile({ size: file.size, type: file.mimeType });
        if (problem) return `${name} — ${problem}`;
      }
      continue;
    }
    // select
    const idx = Number(d.optionIndex);
    if (d.optionIndex === '' || !Number.isInteger(idx) || !f.options?.[idx]) {
      if (f.required && enforceRequired) return `${name}을(를) 선택해주세요.`;
    }
  }
  return null;
}

// ── 표시 ────────────────────────────────────────────────────────────────────

// 화면이 받는 형태 — 라벨·값이 이미 로케일 해석까지 끝났다. 미응답 필드도 포함하며
// value가 빈 문자열이다(어드민이 "안 적었다"를 알아야 한다).
export interface ExtraApplicationAnswerView {
  fieldId: string;
  label: string;
  required: boolean;
  // 사람이 읽는 표현. **file 답변이면 파일명 나열이다** — 빈 문자열로 두면
  // `.filter((a) => a.value)`로 미응답을 거르는 화면(MyApplicationDetailView)에서
  // 첨부가 에러 없이 통째로 사라진다.
  value: string;
  // 정의의 종류. 화면이 값 표시 방식을 고르는 데 쓴다(구글맵 링크는 눌러서 연다).
  kind: ExtraApplicationFieldKind;
  // kind === 'file'이고 응답이 있을 때만. 화면은 이게 있으면 링크 목록을 그리고
  // value는 쓰지 않는다(둘 다 그리면 파일명이 두 번 나온다).
  files?: ExtraAnswerFile[];
}

// 정의 순서대로 답변을 늘어놓는다. 정의가 authority이므로 정의에 없는 답변(관리자가
// 필드를 삭제)은 나오지 않고, kind가 어긋난 답변은 미응답으로 보인다.
export function resolveExtraAnswerViews(
  fields: readonly ExtraApplicationField[],
  answers: readonly ExtraApplicationAnswer[],
  pick: (v: LocalizedJsonText) => string,
): ExtraApplicationAnswerView[] {
  const byId = new Map(answers.map((a) => [a.fieldId, a]));
  return fields.map((f) => {
    const a = byId.get(f.id);
    let value = '';
    let files: ExtraAnswerFile[] | undefined;
    if (a && answerFitsField(a, f)) {
      if (a.kind === 'text' || a.kind === 'textarea' || a.kind === 'map_link') value = a.text;
      else if (a.kind === 'date') value = a.date;
      else if (a.kind === 'date_range') value = `${a.startAt} ~ ${a.endAt}`;
      else if (a.kind === 'file') {
        value = a.files.map((x) => x.name).join(', ');
        files = a.files;
      } else value = pick(a.optionLabel);
    }
    return {
      fieldId: f.id,
      label: pick(f.label),
      required: f.required,
      kind: f.kind,
      value,
      ...(files ? { files } : {}),
    };
  });
}
