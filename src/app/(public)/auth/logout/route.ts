import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

import { publicUrl } from '@/lib/http/public-url';
import { getSupabasePublishableKey, getSupabaseUrl } from '@/lib/supabase/env';

// Public-host logout. Mirror of (admin)/admin/auth/logout — both build
// their own Supabase client inline so the cleared session cookies attach
// to the redirect response instead of going through next/headers, which
// doesn't reliably propagate onto a manually constructed NextResponse.
export async function POST(request: NextRequest) {
  const url = publicUrl(request, '/');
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
