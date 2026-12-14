// 관리자가 캠페인마다 자유롭게 정의하는 추가 필드 (2종).
//
// ─────────────────────────────────────────────────────────────────────────────
// **표시 전용이다.** 판별 기준 한 줄:
//   "이 값을 코드가 읽고 분기하는가?" → 정규 컬럼
//   "화면에 글자로만 나가는가?"        → 추가 필드
//
// requiredKeywords가 리치텍스트(keywords_body_*)에서 배열로 나온 것과 같은 경계의
// 반대편이다 — 그때는 "리턴 콘텐츠 제목에 키워드가 들어갔는지 기계적으로 대조"해야
// 해서 구조가 필요했다. 아래 값들을 추가 필드로 내리면 **조용히** 깨진다:
//
//   · title/intro/business_name 9개
//       → pg_trgm GIN 인덱스 표현식(20260729000000_campaign_search_trgm)에 SQL
//         텍스트로 하드코딩되어 있고 queries/campaigns.ts의 SEARCH_HAYSTACK과
//         바이트 단위로 같아야 한다. 어긋나면 에러가 아니라 seq scan이 된다.
//   · paidArticleFee / contentGuideSummaryKo / titleKo / benefitsBodyKo
//       → 알림톡 치환 변수. 알리고는 심사 등록본과 1바이트만 달라도 발송을 거절하고,
//         paidArticleFee === null 스킵 가드도 여기에 걸려 있다.
//   · campaignType / city / theme / status / isVisible / isAlwaysOpen /
//     applicationEndAt / deletedAt → 목록 필터·정렬·가시성
//   · totalSpots / contentStartAt·EndAt / requiredSocials / requiredKeywords /
//     paidArticleKind / collectsApplicantTime / showMap / mapQuery → 업무 로직
// ─────────────────────────────────────────────────────────────────────────────
//
// 항목 수가 가변이라 로케일 컬럼 3개 관례를 쓸 수 없어 라벨·값을 JSON 안에
// {ko,en,vi} 맵으로 담는다. 배열 순서 = 노출 순서(detailImageUrls와 같은 규약).

import type { LocalizedText } from '@/lib/i18n/config';

// ── 저장 형태 ───────────────────────────────────────────────────────────────

// JSON 안에 담는 3개 언어 묶음. 컬럼 3개 관례를 JSON 안으로 옮긴 것이라 ko가 정본이고
// en/vi는 비면 **키 자체를 뺀다**(읽을 때 pickLocale이 ko로 폴백하므로 ''를 저장할
// 이유가 없다). pickLocale<T>(locale, { ko: T; en?: T|null; vi?: T|null }) 시그니처와
// 구조적으로 호환되므로 import 없이 그대로 넘길 수 있다 — domain 레이어가 런타임으로
// i18n에 의존하지 않는 현 구조를 지킨다.
export interface LocalizedJsonText {
  ko: string;
  en?: string | null;
  vi?: string | null;
}

export const EXTRA_SCHEDULE_KINDS = ['range', 'single'] as const;
export type CampaignExtraScheduleKind = (typeof EXTRA_SCHEDULE_KINDS)[number];

export const EXTRA_SCHEDULE_KIND_LABEL: Record<CampaignExtraScheduleKind, string> = {
  range: '기간',
  single: '단일 날짜',
};

// 기간과 단일이 **서로 다른 키**를 쓰는 게 핵심이다. 공통 startAt + optional endAt으로
// 두면 "기간인데 끝날짜 없음"이 타입상 표현 가능해져 렌더마다 폴백 분기가 생긴다.
// 키를 갈라 두면 그 조합은 애초에 만들 수 없고, 파서를 지난 뒤로는 undefined를 만날
// 일이 없다.
export type CampaignExtraSchedule =
  | { kind: 'range'; label: LocalizedJsonText; startAt: string; endAt: string }
  | { kind: 'single'; label: LocalizedJsonText; date: string };

export const EXTRA_SECTION_KINDS = ['text', 'textarea'] as const;
export type CampaignExtraSectionKind = (typeof EXTRA_SECTION_KINDS)[number];

export const EXTRA_SECTION_KIND_LABEL: Record<CampaignExtraSectionKind, string> = {
  text: '한 줄 텍스트',
  textarea: '여러 줄 텍스트',
};

// 텍스트는 판별 유니언이 아니다 — 두 kind가 담는 값이 같은 평문이고, kind가 가르는 건
// 어드민 폼의 입력 위젯과 글자수 상한뿐이다(상세 페이지 렌더는 구분하지 않는다).
export interface CampaignExtraSection {
  kind: CampaignExtraSectionKind;
  label: LocalizedJsonText;
  value: LocalizedJsonText;
}

// ── 상한 ────────────────────────────────────────────────────────────────────

// 고정 stat이 5줄, 고정 본문 섹션이 5~6개다. 그 두 배 남짓이면 "더 못 만드는" 상황은
// 없으면서, 목록 쿼리가 캠페인당 끌고 오는 JSON 덩치에는 상한이 생긴다
// (queryPublicCampaigns는 select 없이 전 컬럼을 읽고 그 결과가 60초간 캐시된다).
export const CAMPAIGN_EXTRA_SCHEDULE_MAX = 10;
export const CAMPAIGN_EXTRA_SECTION_MAX = 10;

// 사이드바 라벨은 값과 한 줄에서 좌우로 마주 보므로(SidebarStat) 길면 값이 아래로
// 밀리거나 모바일에서 가로 스크롤이 생긴다.
export const CAMPAIGN_EXTRA_LABEL_MAX_LENGTH = 40;

// text는 한 줄로 읽히는 값(CONTENT_GUIDE_SUMMARY_MAX_LENGTH 200과 같은 성격),
// textarea는 문단.
export const CAMPAIGN_EXTRA_SECTION_MAX_LENGTH: Record<CampaignExtraSectionKind, number> = {
  text: 200,
  textarea: 2000,
};

// ── 파서 ────────────────────────────────────────────────────────────────────

// 'YYYY-MM-DD' 형식 검사. date-picker.tsx의 같은 정규식을 재사용하지 않는 이유는 그
// 파일이 'use client' 경계라서다(admin-list-params.ts 등도 같은 이유로 각자 둔다).
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// {ko,en,vi} 맵 하나를 검사·정규화한다. 타입가드로 원본을 통과시키지 않고 새 객체를
// 만드는 이유: 저장된 JSON에 `en: 123` 같은 값이 섞이면 타입가드만으로는 그게
// pickLocale까지 흘러 화면에 "123"이 찍힌다. ko가 비면(공백만이어도) 라벨/값이 없는
// 셈이라 살릴 게 없다 — 호출부가 항목째 버린다.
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

// Prisma의 Json 컬럼은 unknown으로 나온다. 스키마 없이 저장한 값이라 읽는 쪽에서
// 형태를 확인한다 — 한 원소라도 어긋나면 **그것만 버리고 나머지는 살린다**
// (추가 필드 하나 때문에 캠페인 상세 화면 전체가 죽는 편이 더 나쁘다).
// parseReturnDocuments와 달리 filter가 아니라 flatMap인 이유는 라벨을 정규화한
// **새 객체**를 만들기 때문이다.
//
// 개수 상한은 여기서 걸지 않는다 — 파서의 일은 "구조가 깨진 걸 버리는 것"이지 정책
// 집행이 아니다. 읽으면서 자르면 편집 폼(같은 파서를 쓴다)과 상세 화면이 서로 다른
// 걸 보여 주게 되고 관리자는 왜 사라졌는지 알 방법이 없다. 개수는 쓰기 쪽이 막는다.
//
// 손으로 DB를 고친 경우가 아니면 도달할 수 없는 경로다(쓰기 검증이 먼저 막는다).
export function parseCampaignExtraSchedules(raw: unknown): CampaignExtraSchedule[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): CampaignExtraSchedule[] => {
    if (typeof item !== 'object' || item === null) return [];
    const s = item as Record<string, unknown>;
    const label = parseLocalizedJsonText(s.label);
    if (!label) return [];
    if (s.kind === 'range') {
      // 기간인데 끝날짜가 없거나 형식이 깨졌으면 **단일로 격하하지 않고 버린다.**
      // 격하하면 "9/1 ~ 9/30" 캠페인이 "9/1"로 보이는데, 이건 빈 것보다 나쁘다
      // (틀린 정보가 맞는 것처럼 나간다).
      if (typeof s.startAt !== 'string' || !DATE_RE.test(s.startAt)) return [];
      if (typeof s.endAt !== 'string' || !DATE_RE.test(s.endAt)) return [];
      // 같은 형식의 0-padding 문자열이라 사전식 비교가 곧 날짜 비교다(Date 금지 —
      // KST 하루 밀림).
      if (s.startAt > s.endAt) return [];
      return [{ kind: 'range', label, startAt: s.startAt, endAt: s.endAt }];
    }
    if (s.kind === 'single') {
      if (typeof s.date !== 'string' || !DATE_RE.test(s.date)) return [];
      return [{ kind: 'single', label, date: s.date }];
    }
    return []; // 모르는 kind — RETURN_DOCUMENT_LABEL 멤버십 검사와 같은 규약
  });
}

export function parseCampaignExtraSections(raw: unknown): CampaignExtraSection[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): CampaignExtraSection[] => {
    if (typeof item !== 'object' || item === null) return [];
    const s = item as Record<string, unknown>;
    if (s.kind !== 'text' && s.kind !== 'textarea') return [];
    const label = parseLocalizedJsonText(s.label);
    const value = parseLocalizedJsonText(s.value);
    if (!label || !value) return [];
    return [{ kind: s.kind, label, value }];
  });
}

// ── 공개 뷰 형태 (로케일 해석 완료) ─────────────────────────────────────────

// 상세 화면이 받는 형태 — 라벨은 이미 해석이 끝났고, 저장 쪽의 판별 유니언은 여기서
// **납작해진다**: endAt이 있으면 기간, 없으면 단일. 저장 형태가 "기간엔 반드시
// 끝날짜"를 타입으로 보장하고 파서가 그걸 강제하므로 뷰가 유니언을 유지할 이유가
// 없다 — 렌더는 삼항 하나로 끝난다.
export interface CampaignExtraScheduleView {
  label: string;
  startAt: string; // 단일 날짜면 이 값만 있다
  endAt?: string;
}

// kind를 담지 않는다 — 어드민 폼의 위젯과 글자수 상한을 정하는 authoring 관심사라
// 상세 화면은 쓰지 않는다. text/textarea의 표시 스타일이 갈라지면 그때 되살린다.
export interface CampaignExtraSectionView {
  label: string;
  value: string;
}

// label은 호출부(toDomainCampaign)가 pickLocale로 이미 푼 값을 넘긴다 — domain
// 레이어는 i18n을 import하지 않는다.
// 스프레드(`{...s, label}`)를 쓰지 않는 이유: s가 판별 유니언이라 스프레드 결과
// 타입이 분배되면서 startAt/date/endAt이 optional로 뭉개진다.
export function toCampaignExtraScheduleView(
  s: CampaignExtraSchedule,
  label: string,
): CampaignExtraScheduleView {
  return s.kind === 'range'
    ? { label, startAt: s.startAt, endAt: s.endAt }
    : { label, startAt: s.date };
}

// ── 폼 입력 형태 ────────────────────────────────────────────────────────────

// 어드민 폼이 서버 액션에 보내는 한 행. 저장 형태와 달리 **납작하다**: kind를 토글해도
// 입력 상태가 파괴되지 않아야 하기 때문이다(기간↔단일을 오가도 첫 날짜가 보존된다).
// FormValues.paidArticleFee가 숫자 대신 문자열인 것과 같은 이유.
//
// **id는 없다.** dnd-kit이 필요로 하는 정렬 키는 폼이 자기 로컬 state에서 만들어
// 들고 있다가 payload에서 떼어 낸다 — 저장된 id는 아무도 읽지 않는 값이고, 있으면
// 다른 데서 참조하고 싶어진다(= 표시 전용 원칙이 깨진다). 캠페인 복제 시 id가 원본과
// 충돌하는 문제도 함께 사라진다.
export interface CampaignExtraScheduleInput {
  kind: CampaignExtraScheduleKind;
  label: LocalizedText;
  startAt: string; // YYYY-MM-DD
  endAt: string; // YYYY-MM-DD — kind='single'이면 '' (저장 시 버린다)
}

export interface CampaignExtraSectionInput {
  kind: CampaignExtraSectionKind;
  label: LocalizedText;
  value: LocalizedText;
}

// ── 변환 ────────────────────────────────────────────────────────────────────

// LocalizedText → JSON 저장 형태. requiredText/optionalText(localized-columns.ts)의
// JSON 판이다: ko는 trim해서 그대로, en/vi는 비면 **키를 아예 뺀다**.
// (컬럼 관례의 null에 대응. Prisma.JsonNull은 여기 쓰지 않는다 — 그건 컬럼 전체가
// null일 때고, 이 컬럼들은 NOT NULL DEFAULT '[]'다.)
function toLocalizedJsonText(v: LocalizedText): LocalizedJsonText {
  const out: LocalizedJsonText = { ko: v.ko.trim() };
  const en = v.en?.trim();
  const vi = v.vi?.trim();
  if (en) out.en = en;
  if (vi) out.vi = vi;
  return out;
}

const blankLocalized = (v: LocalizedText): boolean =>
  !v.ko.trim() && !v.en?.trim() && !v.vi?.trim();

// 완전히 비어 있는 행 — 관리자가 「추가」를 눌렀다가 아무것도 안 채운 경우.
// toDetailImageUrls가 빈 문자열을 버리는 것과 같은 규약으로 조용히 버린다.
// **일부만** 채워진 행은 여기서 걸러지지 않고 아래 검증이 에러로 돌려보낸다 —
// 조용히 버리면 관리자가 입력한 게 저장 후 사라진 것처럼 보인다.
export function isCampaignExtraScheduleBlank(r: CampaignExtraScheduleInput): boolean {
  return blankLocalized(r.label) && !r.startAt.trim() && !r.endAt.trim();
}

export function isCampaignExtraSectionBlank(r: CampaignExtraSectionInput): boolean {
  return blankLocalized(r.label) && blankLocalized(r.value);
}

// 입력 → 저장 형태. 순서는 폼이 보낸 그대로 유지한다(배열 순서 = 노출 순서).
// 검증을 통과한 입력만 들어온다는 전제다.
export function toCampaignExtraSchedules(
  rows: readonly CampaignExtraScheduleInput[],
): CampaignExtraSchedule[] {
  return rows.map((r) =>
    r.kind === 'range'
      ? {
          kind: 'range' as const,
          label: toLocalizedJsonText(r.label),
          startAt: r.startAt.trim(),
          endAt: r.endAt.trim(),
        }
      : { kind: 'single' as const, label: toLocalizedJsonText(r.label), date: r.startAt.trim() },
  );
}

export function toCampaignExtraSections(
  rows: readonly CampaignExtraSectionInput[],
): CampaignExtraSection[] {
  return rows.map((r) => ({
    kind: r.kind,
    label: toLocalizedJsonText(r.label),
    value: toLocalizedJsonText(r.value),
  }));
}

const toLocalizedText = (v: LocalizedJsonText): LocalizedText => ({
  ko: v.ko,
  en: v.en ?? '',
  vi: v.vi ?? '',
});

// 저장 형태 → 입력 형태. 편집 폼 초기값용 — `?? ''` 처리를 폼이 다시 짜지 않게
// 여기서 한 번만 한다.
export function toCampaignExtraScheduleInput(s: CampaignExtraSchedule): CampaignExtraScheduleInput {
  return s.kind === 'range'
    ? { kind: 'range', label: toLocalizedText(s.label), startAt: s.startAt, endAt: s.endAt }
    : { kind: 'single', label: toLocalizedText(s.label), startAt: s.date, endAt: '' };
}

export function toCampaignExtraSectionInput(s: CampaignExtraSection): CampaignExtraSectionInput {
  return { kind: s.kind, label: toLocalizedText(s.label), value: toLocalizedText(s.value) };
}

// ── 검증 ────────────────────────────────────────────────────────────────────
//
// 생성·수정 액션의 서버측 검증(validateRequiredKeywords와 같은 규약: 통과면 null,
// 아니면 그대로 보여줄 한국어 사유). 빈 행은 이미 걸러진 배열을 받는다.
//
// 문구에 **행 번호**를 넣는 이유: 이 폼은 하단에 serverError 한 줄만 있고 필드별
// 인라인 에러 슬롯이 없어서, 번호가 카드 헤더의 번호와 일치해야 관리자가 찾아간다.
//
// en/vi는 **절대 필수가 아니다.** ko가 정본이고 en/vi는 비면 ko로 폴백하는 게 이
// 프로젝트의 로케일 규약이고, 무엇보다 폼에서 en/vi가 접힘(CollapsibleSection =
// 비제어 아코디언) 안에 있어 강제로 열 수단이 없다 — 필수로 만들면 "빨간 에러는
// 뜨는데 필드가 안 보이는" 상태가 된다.
//
// **과거 날짜를 막지 않는다.** applicationEndAt의 과거 날짜 규칙은 그 값이 "아직
// 모집 중인가" 판정에 쓰이기 때문이고, 추가 필드는 어떤 판정에도 쓰이지 않으므로
// "촬영 완료일" 같은 과거 날짜가 정상이다.

const LOCALES_TO_CHECK = ['ko', 'en', 'vi'] as const;

function labelError(label: LocalizedText, index: number, what: string): string | null {
  if (!label.ko.trim()) return `${index + 1}번째 ${what}의 라벨(한국어)을 입력해주세요.`;
  if (
    LOCALES_TO_CHECK.some((l) => (label[l]?.trim().length ?? 0) > CAMPAIGN_EXTRA_LABEL_MAX_LENGTH)
  )
    return `${what} 라벨은 ${CAMPAIGN_EXTRA_LABEL_MAX_LENGTH}자 이내로 입력해주세요.`;
  return null;
}

export function validateCampaignExtraSchedules(
  rows: readonly CampaignExtraScheduleInput[],
): string | null {
  if (rows.length > CAMPAIGN_EXTRA_SCHEDULE_MAX) {
    return `일정 추가 필드는 최대 ${CAMPAIGN_EXTRA_SCHEDULE_MAX}개까지 등록할 수 있습니다.`;
  }
  for (const [i, r] of rows.entries()) {
    if (r.kind !== 'range' && r.kind !== 'single') {
      return `${i + 1}번째 일정 추가 필드의 종류가 올바르지 않습니다.`;
    }
    const le = labelError(r.label, i, '일정 추가 필드');
    if (le) return le;
    if (!DATE_RE.test(r.startAt.trim())) {
      return `${i + 1}번째 일정 추가 필드의 날짜를 입력해주세요.`;
    }
    if (r.kind === 'range') {
      if (!DATE_RE.test(r.endAt.trim())) {
        return `${i + 1}번째 일정 추가 필드는 기간이므로 종료일을 입력해주세요.`;
      }
      if (r.startAt.trim() > r.endAt.trim()) {
        return `${i + 1}번째 일정 추가 필드의 시작일이 종료일보다 늦을 수 없습니다.`;
      }
    }
    // kind === 'single'이면 endAt은 무시한다 — 폼이 형식 전환 대비로 남겨 둔 값이고
    // 저장 시 버려진다(에러가 아니다).
  }
  return null;
}

export function validateCampaignExtraSections(
  rows: readonly CampaignExtraSectionInput[],
): string | null {
  if (rows.length > CAMPAIGN_EXTRA_SECTION_MAX) {
    return `텍스트 추가 필드는 최대 ${CAMPAIGN_EXTRA_SECTION_MAX}개까지 등록할 수 있습니다.`;
  }
  for (const [i, r] of rows.entries()) {
    if (r.kind !== 'text' && r.kind !== 'textarea') {
      return `${i + 1}번째 텍스트 추가 필드의 종류가 올바르지 않습니다.`;
    }
    const le = labelError(r.label, i, '텍스트 추가 필드');
    if (le) return le;
    if (!r.value.ko.trim()) {
      return `${i + 1}번째 텍스트 추가 필드의 내용(한국어)을 입력해주세요.`;
    }
    const max = CAMPAIGN_EXTRA_SECTION_MAX_LENGTH[r.kind];
    if (LOCALES_TO_CHECK.some((l) => (r.value[l]?.trim().length ?? 0) > max)) {
      return `${i + 1}번째 텍스트 추가 필드의 내용은 ${max}자 이내로 입력해주세요.`;
    }
  }
  return null;
}
