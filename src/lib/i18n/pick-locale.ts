import type { Locale } from '@/lib/i18n/config';

// Resolve a per-locale fixed-column set to a single value with fallback.
//   vi → en → ko,   en → ko,   ko → ko
// `ko` is the base/source (required columns are non-null); en/vi are optional
// and an empty string / null is treated as absent so it falls back.
export function pickLocale<T>(locale: Locale, v: { ko: T; en?: T | null; vi?: T | null }): T {
  const present = (x: T | null | undefined): x is T =>
    x !== null && x !== undefined && !(typeof x === 'string' && x.trim() === '');
  if (locale === 'vi') return present(v.vi) ? v.vi : present(v.en) ? v.en : v.ko;
  if (locale === 'en') return present(v.en) ? v.en : v.ko;
  return v.ko;
}
