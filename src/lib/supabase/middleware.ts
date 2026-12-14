import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

import { getSupabasePublishableKey, getSupabaseUrl } from './env';

// Refreshes the Supabase auth session cookie on every request and returns
// both the response (with refreshed cookies) and the current user.
// Adapted from the official Supabase + Next.js App Router pattern.
//
// Also stamps an `x-pathname` request header so Server Components / auth guards
// can recover the URL the visitor was trying to reach (there's no other way to
// read the current pathname inside a Server Component). Used by require* guards
// to build `/login?redirect=<intended>`.
export async function updateSession(request: NextRequest) {
  const withPathname = () => {
    const headers = new Headers(request.headers);
    headers.set('x-pathname', `${request.nextUrl.pathname}${request.nextUrl.search}`);
    return headers;
  };

  let response = NextResponse.next({ request: { headers: withPathname() } });

  const supabase = createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        // Rebuild AFTER the cookie writes so withPathname() picks up the
        // refreshed cookie header (keeps the forwarded session fresh).
        response = NextResponse.next({ request: { headers: withPathname() } });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return { response, user };
}
