// One-shot handoff of the phone/email a user just typed on /signup to the
// account-link screen, so neither value ever appears in a URL.
//
// This replaced `/link-account?phone=…&email=…`. A query string is not a
// private channel: it shows in the address bar, is kept in browser history, is
// sent as the referrer of subsequent requests, and lands in reverse-proxy
// access logs — and analytics would have shipped it to Google verbatim if we
// weren't stripping query strings (src/lib/analytics/ga.ts). CLAUDE.md forbids
// phone numbers and emails in clear text on log surfaces, and a URL is one.
//
// sessionStorage keeps the values inside the tab that produced them: they are
// never transmitted anywhere, they die with the tab, and they are removed the
// moment they are read, so a later visit to /link-account starts clean.
const STORAGE_KEY = 'campaignhub.account-link-prefill';

export type AccountLinkPrefill = { phone: string; email: string };

export function writeAccountLinkPrefill(prefill: AccountLinkPrefill): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(prefill));
  } catch {
    // Storage can be unavailable (private mode, storage disabled). The prefill
    // is a convenience, so the fallback is simply that the user retypes.
  }
}

// Reads and immediately discards the prefill — call it once, on mount.
export function takeAccountLinkPrefill(): AccountLinkPrefill | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(STORAGE_KEY);
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { phone, email } = parsed as Record<string, unknown>;
    if (typeof phone !== 'string' || typeof email !== 'string') return null;
    return { phone, email };
  } catch {
    return null;
  }
}
