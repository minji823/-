import type { NextRequest } from 'next/server';

// Canonical public origin, independent of the request that happens to be
// serving. Use this — never the request host — for any URL that gets copied
// out of the app and stored somewhere we can't edit later (disclosure banner
// pasted into a blog post, 알림톡 web link). A preview/staging host baked into
// an external post is unfixable, so the origin must not vary per request.
export const PUBLIC_SITE_ORIGIN = 'https://campaign-hub.example.com';

// Caddy reverse-proxies external requests to app:3000, so request.nextUrl
// (and request.url) reflect the upstream container hostname — using those
// for redirects would bounce users back to localhost in production. Read
// the forwarding headers Caddy sets so the public origin is reconstructed
// correctly. Falls back to nextUrl.origin for local dev (no proxy).
export function publicOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedHost && forwardedProto) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return request.nextUrl.origin;
}

// Build a URL on the public origin with the given path (and optional search).
// Path should start with `/`. Search is taken verbatim (`?foo=bar` or empty).
export function publicUrl(request: NextRequest, path: string, search = ''): URL {
  return new URL(`${path}${search}`, publicOrigin(request));
}
