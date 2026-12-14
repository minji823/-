'use client';

import { useEffect, useRef } from 'react';

import { trackEvent } from '@/lib/analytics/ga';

// Reports GA4's `view_search_results` for the campaign search page.
//
// GA's own site-search enhanced measurement cannot do this for us: it picks the
// term out of the URL's query string, and we strip the query string from every
// hit (see lib/analytics/ga.ts). Sending the term as an explicit event
// parameter is the deliberate inverse of that rule — one allowlisted value we
// mean to collect, instead of a whole raw URL we don't control.
//
// `number_of_results` is a custom parameter: it appears in reports only after
// being registered as a custom metric in GA4 (관리 → 맞춤 정의). Zero-result
// searches are the reason to collect it at all.
export function SearchAnalytics({ query, resultCount }: { query: string; resultCount: number }) {
  const reportedQuery = useRef<string | null>(null);

  useEffect(() => {
    if (!query) return;
    // Same term as the last report ⇒ skip. Guards React StrictMode's
    // double-invoked effect in dev, and facet-only changes that keep `q`.
    if (reportedQuery.current === query) return;
    reportedQuery.current = query;
    trackEvent('view_search_results', { search_term: query, number_of_results: resultCount });
  }, [query, resultCount]);

  return null;
}
