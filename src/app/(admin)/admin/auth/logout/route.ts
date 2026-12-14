import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

import { publicUrl } from '@/lib/http/public-url';
import { getSupabasePublishableKey, getSupabaseUrl } from '@/lib/supabase/env';

// Admin-area logout. Sends the user back to /admin/login after clearing the
// session.
//
// We build a Supabase client inline (instead of calling
// createSupabaseServerClient()) so signOut() can write the cleared/expired
// auth cookies onto THIS response. The shared helper writes through
// next/headers cookies(), which doesn't always propagate onto a manually
// constructed NextResponse.redirect — the user would stay technically
// "logged in" on the very next request.
export async function POST(request: NextRequest) {
  const url = publicUrl(request, '/admin/login');
  const response = NextResponse.redirect(url, { status: 303 });

  const supabase = createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  await supabase.auth.signOut();
  return response;
}
