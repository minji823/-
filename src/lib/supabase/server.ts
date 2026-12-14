import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

import { getSupabasePublishableKey, getSupabaseSecretKey, getSupabaseUrl } from './env';

export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Set called from a Server Component — middleware refreshes the session,
          // so this is safe to ignore.
        }
      },
    },
  });
}

// Server-only. Bypasses RLS. Use sparingly — never in API routes triggered
// by user input without your own permission check first.
export function createSupabaseSecretClient() {
  return createServerClient(getSupabaseUrl(), getSupabaseSecretKey(), {
    cookies: { getAll: () => [], setAll: () => {} },
  });
}
