// Shared searchParams rules for the admin list screens (/admin/campaigns,
// /admin/applications). Both lists filter and paginate on the server, so the
// page component parses the URL with the exact same rules the client filter bar
// writes it with — a hand-edited URL then degrades identically on both sides.
//
// Pure module (no 'use client') so server components can import it too.

export const PAGE_SIZES = [10, 20, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 20;

// Typing filters every keystroke would fire a navigation per character, so the
// filter bar waits for the input to settle. 250ms matches GnbSearch's
// autocomplete — fast enough that it doesn't read as lag.
export const SEARCH_DEBOUNCE_MS = 250;

// Server searchParams give `string | string[] | undefined`; the client's
// useSearchParams().get() gives `string | null`. Accept both shapes so callers
// on either side pass their value straight through.
export type RawParam = string | string[] | null | undefined;

export function firstParam(raw: RawParam): string | null {
  if (Array.isArray(raw)) return raw[0] ?? null;
  return raw ?? null;
}

export function isPageSize(n: number): n is PageSize {
  return (PAGE_SIZES as readonly number[]).includes(n);
}

// Anything outside the allow-list is dropped, whether it came from storage or a
// hand-edited ?size=999.
export function parsePageSize(raw: RawParam): PageSize | null {
  const value = firstParam(raw);
  if (!value) return null;
  const n = Number(value);
  return isPageSize(n) ? n : null;
}

// Unknown enum values fall back to 'all' rather than erroring — an admin who
// mangles the URL should see an unfiltered list, not a 500.
export function readEnumParam<T extends string>(raw: RawParam, allowed: readonly T[]): T | 'all' {
  const value = firstParam(raw);
  if (!value) return 'all';
  return (allowed as readonly string[]).includes(value) ? (value as T) : 'all';
}

// 정렬 파라미터. readEnumParam과 달리 'all'이라는 중립 상태가 없다 — 목록은
// 항상 어떤 순서로든 정렬돼 있으므로, 모르는 값은 그 화면의 기본 정렬로 떨어진다.
export function readSortParam<T extends string>(
  raw: RawParam,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = firstParam(raw);
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

// ?page= is user-editable, so only positive integers pass. The upper bound
// needs the row count, so the query layer clamps against totalPages.
export function readPageParam(raw: RawParam): number {
  const value = firstParam(raw);
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

// Id filters must be validated before they reach Prisma: a malformed value
// (?campaign=not-a-uuid) fails the Postgres uuid cast and 500s the page, so it
// can't just be passed through the way an unknown-but-well-formed id can.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readUuidParam(raw: RawParam): string | undefined {
  const value = firstParam(raw);
  return value && UUID_RE.test(value) ? value : undefined;
}

// Date filters travel as YYYY-MM-DD strings end to end (same as the rest of the
// codebase). Reject anything that isn't a real calendar day — '2026-02-31'
// parses as March 3 in JS and would silently shift the filter window.
export function readDateParam(raw: RawParam): string | undefined {
  const value = firstParam(raw);
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString().slice(0, 10) === value ? value : undefined;
}

// Page number list — keeps the first, last and the pages around the current
// one, eliding the rest.
export function pageItems(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const around = new Set([1, total, current, current - 1, current + 1]);
  const pages = [...around].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const items: (number | 'ellipsis')[] = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1] > 1) items.push('ellipsis');
    items.push(p);
  });
  return items;
}

// Always at least 1 so an empty result still renders "1 / 1" instead of "1 / 0".
export function totalPagesFor(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

// KST calendar-day helpers. `appliedAt` is a timestamptz but admins mean Korean
// calendar days, so the upper bound is the *next* day's start with `lt` — using
// `lte` on the day itself would cut off everything after 00:00.
const KST_OFFSET = '+09:00';

export function kstDayStart(day: string): Date {
  return new Date(`${day}T00:00:00${KST_OFFSET}`);
}

export function kstNextDayStart(day: string): Date {
  const next = new Date(kstDayStart(day).getTime() + 24 * 60 * 60 * 1000);
  return next;
}

// `visitDate` is a Postgres DATE, which Prisma round-trips as UTC midnight.
// Compare it against UTC midnight too — applying the KST offset here would
// shift every comparison by a day.
export function utcDay(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

// Today in KST as YYYY-MM-DD — date-range presets must not use the browser's
// timezone. Lives in lib/kst so the public apply form shares the same clock.
export { kstToday } from './kst';

export function shiftDay(day: string, days: number): string {
  return new Date(utcDay(day).getTime() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
