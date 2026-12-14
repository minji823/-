import { getRequestConfig } from 'next-intl/server';
import { cookies } from 'next/headers';

import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from '../src/lib/i18n/config';
import koMessages from './messages/ko.json';

// Cookie-based locale (no URL prefix). The multilingual audience is
// authenticated partner staff, not search traffic, so we resolve locale from a
// cookie instead of a routing segment — see i18n/source/README.md.

// Deep-merge active-locale messages over the Korean base so any key that is
// missing or left blank in en/vi transparently falls back to Korean instead of
// rendering blank. `any` here is unavoidable — messages are arbitrarily nested
// JSON with no shared static shape across the recursion.
/* eslint-disable @typescript-eslint/no-explicit-any */
function mergeFallback(base: any, override: any): any {
  if (override == null) return base;
  if (typeof override === 'string') return override.trim() === '' ? base : override;
  const out: any = Array.isArray(base) ? [...base] : { ...base };
  for (const key of Object.keys(override)) {
    out[key] = key in base ? mergeFallback(base[key], override[key]) : override[key];
  }
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export default getRequestConfig(async () => {
  const cookieValue = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale: Locale = isLocale(cookieValue) ? cookieValue : DEFAULT_LOCALE;
  const messages =
    locale === 'ko'
      ? koMessages
      : mergeFallback(koMessages, (await import(`./messages/${locale}.json`)).default);
  return { locale, messages };
});
