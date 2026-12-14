// Google Analytics 4 (gtag.js) — client-side plumbing.
//
// The measurement ID is read at runtime from GA_MEASUREMENT_ID and passed to
// <GoogleAnalytics> as a prop (see (public)/layout.tsx). It is deliberately NOT
// a NEXT_PUBLIC_ variable: nothing analytics-related is inlined into the build,
// so the container's .env decides — same reasoning as the Supabase values the
// root layout injects. Unset (or malformed) ⇒ the tag never loads and the
// browser makes no request to Google at all.

type ConsentState = 'granted' | 'denied';

type GtagFn = {
  (command: 'js', value: Date): void;
  (command: 'config', measurementId: string, params?: Record<string, unknown>): void;
  (command: 'set', params: Record<string, unknown>): void;
  (command: 'event', eventName: string, params?: Record<string, unknown>): void;
  (command: 'consent', mode: 'default' | 'update', params: Record<string, ConsentState>): void;
};

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: GtagFn;
  }
}

// Measurement IDs are `G-` + an alphanumeric suffix. Anything else is treated
// as "not configured" rather than half-loading a broken tag.
const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]{4,}$/;

export function isValidMeasurementId(id: string | undefined | null): id is string {
  return typeof id === 'string' && MEASUREMENT_ID_PATTERN.test(id);
}

export function gtagScriptUrl(measurementId: string): string {
  return `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
}

// Google's own stub, kept verbatim in shape: commands are queued into
// window.dataLayer and replayed once gtag.js finishes loading. That queue is
// why our React effect may run before the script lands without losing hits.
//
// It must push the `arguments` object (array-like, read positionally by
// gtag.js), so this stays a function declaration rather than an arrow.
export function ensureGtag(): GtagFn {
  window.dataLayer = window.dataLayer ?? [];
  if (!window.gtag) {
    function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    }
    window.gtag = gtag as GtagFn;
  }
  return window.gtag;
}

// gtag's documented per-property opt-out switch. While
// `window['ga-disable-G-…']` is true the loaded tag sends nothing at all — no
// page_view, and none of the automatically collected events (scroll, outbound
// click, user_engagement) either. This is how /admin is fenced off: a
// client-side navigation out of the public area leaves gtag.js sitting in the
// document, so removing our component is not by itself enough to stop it.
export function setMeasurementDisabled(measurementId: string, disabled: boolean): void {
  // Window has no index signature and the flag name is composed at runtime, so
  // the cast is unavoidable here; it stays in this one helper.
  (window as unknown as Record<string, boolean>)[`ga-disable-${measurementId}`] = disabled;
}

// --- URL sanitisation ------------------------------------------------------
// GA only ever receives origin + path — the query string is dropped before any
// hit leaves the browser. CLAUDE.md forbids phone numbers and emails leaving
// the app in clear text, and a hit sent to Google is exactly that.
//
// No route puts personal data in its query string today (the one that did,
// `/link-account?phone=&email=`, now hands those values over in-tab — see
// lib/account-link-prefill.ts), but the stripping stays: it fails closed, so a
// new route that reintroduces the problem is covered without anyone
// remembering this file, and free-text parameters like `/search?q=` carry
// whatever a user typed.
//
// The cost is that filter/search parameters don't appear in GA reports. Where a
// specific one is genuinely needed, send it as an explicit event parameter
// instead (SearchAnalytics.tsx does this for search terms), or add an allowlist
// of parameter names here — never a denylist.
export function sanitizeLocation(href: string): string {
  try {
    const url = new URL(href);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '';
  }
}

// Referrers get the same treatment, but only for our own URLs: an external
// referrer carries no data of ours and its query string is legitimate
// acquisition data (e.g. the search engine that sent the visitor).
export function sanitizeReferrer(referrer: string, origin: string): string {
  if (!referrer) return '';
  try {
    const url = new URL(referrer);
    return url.origin === origin ? `${url.origin}${url.pathname}` : referrer;
  } catch {
    return '';
  }
}

// Custom events. Use this instead of touching window.gtag directly — it goes
// through the queue above, so a call that fires before gtag.js has loaded (or
// while GA is unconfigured, where it is simply dropped) is not lost.
export function trackEvent(name: string, params?: Record<string, unknown>): void {
  if (typeof window === 'undefined' || !window.gtag) return;
  window.gtag('event', name, params);
}

// GA4 keeps at most 100 characters of an event parameter value. Cutting it
// ourselves (by code point, so a surrogate pair is never split) keeps the
// stored value deterministic instead of relying on GA's own truncation.
export const GA_PARAM_MAX_LENGTH = 100;

export function gaParamValue(value: string): string {
  return Array.from(value).slice(0, GA_PARAM_MAX_LENGTH).join('');
}
