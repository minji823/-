// Open-redirect guard for the login/return-URL flow. Only internal absolute
// paths are allowed — anything that could navigate off-site is dropped to the
// fallback.
//
// Prefix checks alone are not enough. The WHATWG URL parser (browsers and
// Node's `new URL` alike) strips ASCII tab/CR/LF anywhere in the input and
// treats `\` as `/`, so `/\t/evil.com` passes a "starts with / but not //"
// test yet resolves to `https://evil.com/`. Hence two layers:
//   1. reject control characters and backslashes outright — no legitimate
//      in-app path contains them;
//   2. resolve against a sentinel origin and require the origin to survive,
//      which catches any normalization trick the first layer didn't foresee.
// The original string is returned (not the re-serialized URL) so callers keep
// exactly the path they asked for.
const SENTINEL_ORIGIN = 'http://redirect-check.invalid';

const UNSAFE_CHARS = /[\u0000-\u001f\u007f\\]/;

export function safeRedirectPath(path: string | null | undefined, fallback = '/'): string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || UNSAFE_CHARS.test(path)) {
    return fallback;
  }
  try {
    if (new URL(path, SENTINEL_ORIGIN).origin !== SENTINEL_ORIGIN) return fallback;
  } catch {
    return fallback;
  }
  return path;
}
