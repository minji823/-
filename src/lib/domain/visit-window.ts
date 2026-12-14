// 이용 가능 기간 · 이용 불가 날짜 — 관리자가 캠페인마다 정하는, 인플루언서가
// `Application.visitDate`로 고를 수 있는 날짜의 제약.
//
// 지금까지 이 값에 걸린 규칙은 날짜 하한(지금은 earliestApplicableDate) 하나뿐이었다. 업체가 실제로
// 손님을 받을 수 있는 구간이 정해져 있어도 아무 날짜나 신청됐고, 어긋난 건은 선정
// **후에** 「이용 불가 안내」 → 1:1 문의 → 「이용일 변경」으로 사람이 되돌렸다.
// 사후 수습을 사전 제약으로 옮긴 것이 이 모듈이다.
//
// ─────────────────────────────────────────────────────────────────────────────
// **요일 반복 규칙을 저장하지 않는다.** 어드민 폼의 요일 버튼은 누르는 즉시 기간
// 내 해당 요일을 개별 날짜로 풀어서 목록에 넣는다(datesWithWeekdayInRange).
// 규칙으로 저장하면 ① 소비 지점 다섯 곳(신청 · 검토 대기 수정 · 변경 요청 · 변경
// 승인 · 이용일 변경)이 전부 전개기를 거쳐야 하고 ② 관리자가 나중에 기간을 늘렸을
// 때 새로 생긴 날짜에도 규칙이 적용되는지가 애매해져, 이미 받아 둔 신청건의 유효성이
// 무관한 수정으로 조용히 뒤집힌다.
// ─────────────────────────────────────────────────────────────────────────────
//
// 날짜는 전부 'YYYY-MM-DD' 문자열이다 — 코드베이스 전역 규약이고, 같은 형식끼리는
// 사전순 비교가 곧 날짜 비교라 비교에 Date 객체를 만들 필요가 없다(만들면 UTC/로컬
// 자정 어느 쪽으로 파싱되는지에 따라 하루씩 밀린다).

import { kstToday } from '@/lib/kst';

export interface VisitWindow {
  /** 이용 가능 기간 시작. endAt과 항상 짝이다 — 한쪽만 있는 상태는 만들지 않는다. */
  startAt?: string;
  endAt?: string;
  /** 기간 안에서 신청을 받지 않는 날짜. 정렬·중복 제거된 상태로 보관한다. */
  blockedDates: string[];
}

/** 기간·불가일이 하나도 없는 창 = 제약 없음. 컬럼이 비어 있을 때의 값. */
export const UNRESTRICTED_VISIT_WINDOW: VisitWindow = { blockedDates: [] };

/** DB 행(@db.Date + TEXT[]) → VisitWindow. 액션·조회 계층이 공유하는 관문 하나. */
export function visitWindowFromColumns(row: {
  visitPeriodStartAt: Date | null;
  visitPeriodEndAt: Date | null;
  visitBlockedDates: string[];
}): VisitWindow {
  return {
    // @db.Date는 UTC 자정으로 읽히므로 slice가 곧 그 날짜다 — 코드베이스 전역이
    // 쓰는 관용구(row.visitDate.toISOString().slice(0, 10))와 같다.
    startAt: row.visitPeriodStartAt?.toISOString().slice(0, 10),
    endAt: row.visitPeriodEndAt?.toISOString().slice(0, 10),
    blockedDates: row.visitBlockedDates,
  };
}

// 불가일 개수 상한. 요일 일괄 토글이 있어 한 번에 수십 개가 들어오므로 넉넉해야
// 하지만(6개월 × 주 2회 휴무 ≈ 52일), 무한히 받으면 폼 payload와 캠페인 행이
// 함께 부푼다. 1년치가 실질적인 천장이다.
export const VISIT_BLOCKED_DATES_MAX = 366;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `YYYY-MM-DD`이고 실제 달력에 있는 날짜인지. 서버 액션이 받은 날짜 문자열은 이 검사를
 * 먼저 통과해야 한다 — 아래 검증들은 문자열 사전순 비교라 형식이 틀린 값을 걸러내지
 * 못하고, 저장(`new Date(s)`)은 틀린 값을 조용히 다른 날로 바꾼다. 예: `2027-02-30`은
 * 3/2로, `2027-01-01T00:00:00+14:00`은 12/31로 저장돼 이용 불가일·신청 하한·이용 기간을
 * 하루씩 비켜 갔다(2026-11 보안 검토).
 */
export function isValidDateOnly(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** 방문·이용 시간: 00:00–23:30, 30분 단위. `99:30` 같은 값을 막는다. */
export function isValidTimeSlot(value: string): boolean {
  return /^([01]\d|2[0-3]):(00|30)$/.test(value);
}

const INVALID_DATE_MESSAGE = '날짜 형식이 올바르지 않습니다. 달력에서 다시 선택해주세요.';

export const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;

// ── 날짜 산술 ────────────────────────────────────────────────────────────────
// 안에서만 Date를 쓰고 밖으로는 문자열만 내보낸다. UTC 자정으로 파싱해 UTC로
// 읽으므로 실행 환경의 타임존과 무관하다 — 브라우저(KST/ICT)와 서버가 같은 답을
// 낸다.

function toUtcDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** 그 날짜의 요일 (0=일 … 6=토). */
export function weekdayOf(value: string): number {
  return toUtcDate(value).getUTCDay();
}

/** a ~ b (양끝 포함) 사이 모든 날짜. 순서는 무관하게 받아 오름차순으로 돌려준다. */
export function datesBetween(a: string, b: string): string[] {
  const [from, to] = a <= b ? [a, b] : [b, a];
  const out: string[] = [];
  for (const cur = toUtcDate(from); toDateString(cur) <= to; cur.setUTCDate(cur.getUTCDate() + 1)) {
    out.push(toDateString(cur));
  }
  return out;
}

/** 기간 안에서 특정 요일인 날짜 전부. 어드민 폼의 요일 일괄 토글이 쓴다. */
export function datesWithWeekdayInRange(startAt: string, endAt: string, weekday: number): string[] {
  return datesBetween(startAt, endAt).filter((d) => weekdayOf(d) === weekday);
}

/** 신청 시 고를 수 있는 가장 이른 날이 오늘로부터 며칠 뒤인지. */
export const APPLICATION_LEAD_DAYS = 4;

/**
 * KST 날짜 `today`(YYYY-MM-DD) 기준 신청 하한 — today + 4일.
 * 오늘 포함 3일 뒤까지는 업체가 손님을 준비할 시간이 없어 받지 않는다는 운영
 * 요청이다(오늘 09-30 → 10-03까지 불가, 10-04부터 가능).
 *
 * 문자열을 받는 판이 따로 있는 이유: 목록·상세의 마감 판정은 서버 페이지가
 * kstToday()로 계산해 내려준 `today` 프롭을 쓴다(자정 경계에서 SSR과 어긋나지
 * 않게). 같은 하한을 그 값에서도 얻어야 한다.
 */
export function applicationFloor(today: string): string {
  const d = toUtcDate(today);
  d.setUTCDate(d.getUTCDate() + APPLICATION_LEAD_DAYS);
  return toDateString(d);
}

/**
 * 신청 · 검토 대기 수정 · 선정 후 일정 변경의 새 날짜가 공유하는 하한 — KST 오늘 + 4일.
 * 관리자 경로(이용일 변경 · 변경 승인)에는 걸지 않는다.
 */
export function earliestApplicableDate(now: Date = new Date()): string {
  return applicationFloor(kstToday(now));
}

/**
 * 날짜가 신청 하한 이후인지. 두 자리에서 쓴다.
 * - 검토 대기 수정: 저장된 날짜가 하한 안으로 들어온 건은 다른 항목도 직접 고칠 수
 *   없고 1:1 문의로 넘긴다. 업체가 이미 그 날짜로 준비에 들어갔을 수 있는 구간이다.
 * - 선정 후 일정 변경: 새로 고르는 날짜가 신규 신청과 같은 하한을 통과해야 한다.
 */
export function isApplicableDate(date: string, now: Date = new Date()): boolean {
  return date >= earliestApplicableDate(now);
}

/**
 * 날짜 칸 아래 붙는 하한 안내 한 줄. 달력 앞쪽 4일이 왜 회색인지 알려준다.
 * 신청 폼 · 검토 대기 수정 · 일정 변경 창이 같은 문구를 쓴다.
 */
export function applicationFloorNotice(now: Date = new Date()): string {
  return `오늘 포함 ${APPLICATION_LEAD_DAYS - 1}일 이내 날짜는 선택할 수 없습니다 (${earliestApplicableDate(now)}부터 선택 가능)`;
}

/**
 * 지금 신청할 때 고를 수 있는 가장 이른 날짜. 하나도 없으면 null.
 * 하한(today + 4일)과 기간 시작 중 늦은 쪽부터 기간 끝까지, 불가일이 아닌 첫 날이다.
 * 기간이 없으면 하한이 곧 답이다(끝이 없으니 언제나 고를 날이 있다).
 *
 * null이면 공개 화면은 캠페인을 마감으로 보이고(campaignClosureReason), 관리자
 * 폼은 경고를 띄운다. 달력이 전부 회색인데 「모집중」으로 열려 있으면 사용자는 폼을
 * 다 채운 뒤에야 막힌 것을 안다.
 */
export function firstApplicableDate(w: VisitWindow, today: string): string | null {
  const floor = visitWindowFromDate(w, applicationFloor(today));
  if (!w.endAt) return floor;
  if (floor > w.endAt) return null;
  const blocked = new Set(w.blockedDates);
  return datesBetween(floor, w.endAt).find((d) => !blocked.has(d)) ?? null;
}

// ── 판정 ────────────────────────────────────────────────────────────────────

export function hasVisitPeriod(w: VisitWindow): w is VisitWindow & {
  startAt: string;
  endAt: string;
} {
  return !!w.startAt && !!w.endAt;
}

/** 제약이 하나라도 걸려 있는지. 안내 문구를 그릴지 정할 때 쓴다. */
export function isVisitWindowRestricted(w: VisitWindow): boolean {
  return hasVisitPeriod(w) || w.blockedDates.length > 0;
}

/**
 * 달력에 넘길 하한 — KST 오늘과 기간 시작 중 **늦은 쪽**.
 * 기간이 이미 시작한 캠페인이면 오늘이, 아직 안 왔으면 기간 시작이 하한이 된다.
 */
export function visitWindowFromDate(w: VisitWindow, today: string = kstToday()): string {
  return w.startAt && w.startAt > today ? w.startAt : today;
}

/**
 * 날짜 칸 아래에 붙는 안내 한 줄. 제약이 없으면 null이라 아무것도 그리지 않는다.
 * 불가 날짜를 나열하지 않는 이유: 달력이 이미 회색으로 보여 주고, 수십 개가
 * 지정된 캠페인에서는 안내문이 폼 절반을 차지한다.
 */
export function visitWindowNotice(w: VisitWindow): string | null {
  if (!isVisitWindowRestricted(w)) return null;
  const parts: string[] = [];
  if (hasVisitPeriod(w)) parts.push(`이용 가능 기간 ${w.startAt} ~ ${w.endAt}`);
  if (w.blockedDates.length > 0) parts.push('일부 날짜는 선택할 수 없습니다');
  return parts.join(' · ');
}

/** 날짜 하나가 창 밖(기간 밖이거나 불가일)인지. 기존 신청건 충돌 집계가 쓴다. */
export function isVisitDateOutsideWindow(visitDate: string, w: VisitWindow): boolean {
  if (w.startAt && visitDate < w.startAt) return true;
  if (w.endAt && visitDate > w.endAt) return true;
  return w.blockedDates.includes(visitDate);
}

/**
 * 인플루언서가 고른 날짜가 창 안에 드는지. 통과면 null, 아니면 그대로 화면에
 * 보여줄 사유 — 이 코드베이스의 검증 규약이다.
 *
 * `label`은 타입별 라벨(`이용 희망일` / `컨텐츠 발행 가능일`)이다. 문구가 화면
 * 라벨과 같아야 사용자가 어느 칸을 고쳐야 하는지 안다.
 *
 * `enforceBlocked=false`는 **관리자 경로 전용**이다. 「이용일 변경」·「변경 승인」은
 * 업체와 협의가 끝난 결과를 반영하는 자리라, 업체가 예외적으로 휴무일에 받아주기로
 * 한 건을 관리자가 입력할 수 없으면 그 상황을 처리할 경로가 사라진다(일정 변경
 * 1회 제한을 관리자에게 「막지 않고 경고만」으로 둔 것과 같은 판단). 기간 범위는
 * 관리자에게도 하드다 — 기간 밖은 협의 대상이 아니라 캠페인이 끝난 구간이다.
 */
export function validateVisitDateInWindow(
  visitDate: string,
  w: VisitWindow,
  label: string,
  opts: { enforceBlocked?: boolean } = {},
): string | null {
  if (!isValidDateOnly(visitDate)) return INVALID_DATE_MESSAGE;
  if (w.startAt && visitDate < w.startAt) {
    return `${label}은 ${w.startAt} 이후로 선택해주세요.`;
  }
  if (w.endAt && visitDate > w.endAt) {
    return `${label}은 ${w.endAt} 이전으로 선택해주세요.`;
  }
  if (opts.enforceBlocked !== false && w.blockedDates.includes(visitDate)) {
    return `${visitDate}은 이용할 수 없는 날짜입니다. 다른 날짜를 선택해주세요.`;
  }
  return null;
}

/**
 * 신청·수정·일정 변경이 공유하는 날짜·시간 검증.
 *
 * 예전엔 이 판정이 applyToCampaignAction과 application-changes.ts에 문구까지 같은
 * 복사본으로 두 벌 있었다. 여기서 갈리면 폼은 통과했는데 저장이 거절되는 사고가
 * 난다 — 그래서 도메인 모듈로 올려 클라이언트 폼까지 같은 함수를 부른다.
 */
export function validateVisitSchedule(args: {
  visitDate: string;
  applicantTime?: string;
  collectsApplicantTime: boolean;
  window: VisitWindow;
  /** 기자단은 같은 컬럼이 "컨텐츠 발행 가능일"로 읽힌다. */
  visitDateLabel?: string;
  enforceBlocked?: boolean;
  now?: Date;
}): string | null {
  const {
    visitDate,
    applicantTime,
    collectsApplicantTime,
    window: w,
    visitDateLabel = '이용 희망일',
    enforceBlocked,
    now = new Date(),
  } = args;

  if (!isValidDateOnly(visitDate)) return INVALID_DATE_MESSAGE;
  const earliest = earliestApplicableDate(now);
  if (visitDate < earliest) return `${visitDateLabel}은 ${earliest} 이후로 선택해주세요.`;

  const windowError = validateVisitDateInWindow(visitDate, w, visitDateLabel, { enforceBlocked });
  if (windowError) return windowError;

  if (!collectsApplicantTime) return null;
  if (!applicantTime) return '방문 시간을 입력해주세요.';
  if (!isValidTimeSlot(applicantTime)) return '방문 시간은 30분 단위로 선택해주세요.';
  // 오늘은 위 하한에 걸려 여기까지 오지 않으므로 「현재 시간 이후」 검사는 없다.
  return null;
}

// ── 관리자 입력 (캠페인 폼) ──────────────────────────────────────────────────

/** 중복 제거 · 정렬 · 형식 불량 제거. 저장 직전과 폼 상태 갱신에 모두 쓴다. */
export function normalizeVisitWindow(w: VisitWindow): VisitWindow {
  const period = hasVisitPeriod(w) ? { startAt: w.startAt, endAt: w.endAt } : {};
  const blocked = [...new Set(w.blockedDates.filter((d) => DATE_RE.test(d)))].sort();
  return { ...period, blockedDates: blocked };
}

/**
 * 관리자 입력 검증. 캠페인 폼(클라이언트 1차)과 validateForm(서버)이 같이 부른다.
 *
 * **과거 날짜는 허용한다** — 이미 시작한 캠페인의 문구를 고치려고 들어왔을 때
 * 지난 기간 때문에 저장이 막히면 안 된다(`allowPastDeadline`과 같은 정신).
 */
export function validateVisitWindow(w: VisitWindow): string | null {
  const hasStart = !!w.startAt;
  const hasEnd = !!w.endAt;
  if (hasStart !== hasEnd) {
    return '이용 가능 기간은 시작일과 종료일을 모두 입력하거나 모두 비워주세요.';
  }
  if (hasStart && w.startAt! > w.endAt!) {
    return '이용 가능 기간의 시작일이 종료일보다 늦을 수 없습니다.';
  }

  const blocked = w.blockedDates;
  if (blocked.length === 0) return null;

  if (!hasStart) {
    return '이용 불가 날짜를 지정하려면 이용 가능 기간을 먼저 설정해주세요.';
  }
  if (blocked.some((d) => !DATE_RE.test(d))) {
    return '이용 불가 날짜의 형식이 올바르지 않습니다.';
  }
  // 기간을 좁힌 뒤 남은 찌꺼기를 조용히 두지 않는다 — 관리자가 어떤 날짜를 막아
  // 뒀는지 화면과 저장값이 어긋나기 때문이다.
  if (blocked.some((d) => d < w.startAt! || d > w.endAt!)) {
    return '이용 불가 날짜가 이용 가능 기간을 벗어났습니다. 기간을 넓히거나 해당 날짜를 지워주세요.';
  }
  if (blocked.length > VISIT_BLOCKED_DATES_MAX) {
    return `이용 불가 날짜는 최대 ${VISIT_BLOCKED_DATES_MAX}일까지 지정할 수 있습니다.`;
  }
  // 전부 막으면 아무도 신청할 수 없는 캠페인이 만들어진다. 실수 외의 의도가 없다.
  if (new Set(blocked).size >= datesBetween(w.startAt!, w.endAt!).length) {
    return '이용 가능한 날짜가 하나도 남지 않습니다. 기간을 넓히거나 불가 날짜를 줄여주세요.';
  }
  return null;
}
