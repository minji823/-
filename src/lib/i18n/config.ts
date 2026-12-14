// Shared locale config — the single source of truth for supported locales,
// consumed by i18n/request.ts (next-intl), the setLocale action, and the
// language switcher. Persisting per-user locale (Profile.locale) is a later
// step; for now locale lives only in the NEXT_LOCALE cookie.
export const LOCALES = ['ko', 'en', 'vi'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'ko';
export const LOCALE_COOKIE = 'NEXT_LOCALE';

// Language names shown in the switcher — each in its own language (endonym).
export const LOCALE_LABELS: Record<Locale, string> = {
  ko: '한국어',
  en: 'English',
  vi: 'Tiếng Việt',
};

export function isLocale(value: string | undefined | null): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

// Admin content is authored per locale. `ko` is the required base; `en`/`vi`
// are optional (empty → falls back to ko at read via pickLocale).
// Text fields carry '' when unfilled; rich-text bodies carry undefined.
export type LocalizedText = Record<Locale, string>;
export type LocalizedBody = { ko?: unknown; en?: unknown; vi?: unknown };

export const EMPTY_LOCALIZED_TEXT: LocalizedText = { ko: '', en: '', vi: '' };
