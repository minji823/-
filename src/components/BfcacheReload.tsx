'use client';

import { useEffect } from 'react';

// The browser's back/forward cache (bfcache) restores a page as a frozen
// snapshot WITHOUT hitting the server — so middleware doesn't run (a logged-in
// user stays stuck on a stale /login, no bounce) and auth-dependent UI (the
// header) shows the pre-login session. Confirmed via server logs: a bfcache
// back produced no middleware hit at all, which is why router.refresh() (a
// client re-fetch on a frozen tree) couldn't fix it.
//
// On bfcache restore, force a full reload: it re-navigates for real, so
// middleware runs (bounce) and the page re-renders against the live session.
export function BfcacheReload() {
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);
  return null;
}
