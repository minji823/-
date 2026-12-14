import { NextResponse, type NextRequest } from 'next/server';

import { mustChangePassword } from '@/lib/auth/password-flag';
import { safeRedirectPath } from '@/lib/http/safe-redirect';
import { updateSession } from '@/lib/supabase/middleware';

// Paths an account marked must_change_password is still allowed to reach.
// Anything else gets bounced to /change-password.
const PASSWORD_CHANGE_ALLOW_LIST = new Set([
  '/change-password',
  '/auth/logout',
  '/auth/callback',
  '/admin/auth/logout',
  '/admin/auth/callback',
]);

export async function proxy(request: NextRequest) {
  const { response, user } = await updateSession(request);
  const { pathname } = request.nextUrl;

  // Logged-in users hitting the public login/signup forms get bounced away.
  // Honor the ?redirect= target (the page they were headed to) so e.g. Kakao
  // login → back button lands back on the intended page instead of home.
  if (user && (pathname === '/login' || pathname === '/signup')) {
    const dest = safeRedirectPath(request.nextUrl.searchParams.get('redirect'), '/');
    return NextResponse.redirect(new URL(dest, request.url));
  }

  // Force password change for admin-provisioned brand accounts (the create
  // action sets app_metadata.must_change_password = true; the password change
  // action clears it, both with the secret key). app_metadata, not
  // user_metadata — users can rewrite their own user_metadata from the browser
  // and would simply clear the flag. Reading it from the session user needs no
  // DB hit. Server actions posted to an allowed path still run, so the brand
  // guards check the same flag (lib/auth/session.ts).
  if (user) {
    if (mustChangePassword(user) && !PASSWORD_CHANGE_ALLOW_LIST.has(pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = '/change-password';
      url.search = '';
      return NextResponse.redirect(url);
    }
  }

  // Admin routes are role-gated by requireAdmin() in each page; the dedicated
  // /admin/login form handles the unauthenticated case via its own redirect
  // search param. We just refresh the session here.
  return response;
}

// robots.txt / sitemap.xml are excluded because they have no session to
// refresh: running updateSession() on them would hit Supabase on every crawler
// fetch and attach auth cookies to a response meant to be publicly cacheable.
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|robots\\.txt|sitemap\\.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
