'use client';

import { usePathname } from 'next/navigation';
import Script from 'next/script';
import { useEffect, useRef } from 'react';

import {
  ensureGtag,
  gtagScriptUrl,
  isValidMeasurementId,
  sanitizeLocation,
  sanitizeReferrer,
  setMeasurementDisabled,
} from '@/lib/analytics/ga';

// Loads gtag.js and reports one page_view per route, including client-side
// navigations (App Router pushState never reloads the document, so GA would
// otherwise only ever see the entry page).
//
// Mounted from the ROOT layout, not the (public) one, because /admin has to be
// excluded actively rather than by absence — see the mute below.
//
// IMPORTANT — the GA4 web stream must have enhanced measurement's
// "History changes"(브라우저 방문 기록 변경) turned OFF. If it stays on, GA sends
// its own page_view on every pushState, which (1) double-counts every
// navigation alongside the one sent here and (2) uses the raw URL, bypassing
// the query-string stripping in lib/analytics/ga.ts.
export function GoogleAnalytics({ measurementId }: { measurementId: string }) {
  const pathname = usePathname();
  // Config commands are sent once per document; page_views once per route.
  const configured = useRef(false);
  const previousLocation = useRef<string | null>(null);

  // /admin is internal tooling — it should not appear in the reports at all.
  // Mounting GA only under (public) is not sufficient: route groups share the
  // root layout, so a client-side navigation from the public area into /admin
  // unmounts this component while leaving gtag.js loaded in the document,
  // where it would keep sending scroll / engagement events attributed to the
  // last public URL. So the tag is muted outright for the duration.
  const isAdminRoute = pathname.startsWith('/admin');

  useEffect(() => {
    if (!isValidMeasurementId(measurementId)) return;

    // Kept in sync with the route, in both directions: entering /admin mutes
    // the tag, leaving it un-mutes. Done before ensureGtag() so an admin-only
    // session never even gets the dataLayer stub.
    setMeasurementDisabled(measurementId, isAdminRoute);
    if (isAdminRoute) return;

    const gtag = ensureGtag();

    if (!configured.current) {
      configured.current = true;
      gtag('js', new Date());
      // Measurement only: advertising storage stays denied, so gtag sets no
      // ad cookies and no ads/remarketing identifiers are collected. Enabling
      // Google 신호 데이터 or Ads linking later needs both an explicit decision
      // and extra CSP origins (see next.config.ts).
      gtag('consent', 'default', {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      });
      // send_page_view: false — GA's automatic page_view would carry the raw
      // URL. Every page_view is sent below with a sanitized page_location.
      gtag('config', measurementId, { send_page_view: false });
    }

    const location = sanitizeLocation(window.location.href);
    // Same sanitized location as the last hit ⇒ nothing new to report. In
    // practice this only triggers on React StrictMode's double-invoked effect
    // in dev (the effect's deps can't otherwise repeat), and it keeps that from
    // double-counting the entry page. Query-only changes (/search?q=a → ?q=b)
    // land here too, correctly: the query is stripped, so it is the same page.
    if (previousLocation.current === location) return;
    // Coming back from /admin, the referrer is the last public page rather than
    // the admin URL we passed through — deliberate: admin paths stay out of GA.
    const referrer =
      previousLocation.current ?? sanitizeReferrer(document.referrer, window.location.origin);
    previousLocation.current = location;

    // `set` before the event so that anything gtag decides to send on its own
    // inherits the sanitized values rather than reading location.href.
    gtag('set', { page_location: location, page_title: document.title });
    gtag('event', 'page_view', {
      page_location: location,
      page_referrer: referrer,
      page_title: document.title,
    });
  }, [measurementId, isAdminRoute, pathname]);

  // Landing straight on /admin pulls no script at all. (Once loaded, next/script
  // keeps the tag in the document even if this unmounts — that is what the mute
  // above is for.)
  if (!isValidMeasurementId(measurementId) || isAdminRoute) return null;

  return <Script src={gtagScriptUrl(measurementId)} strategy="afterInteractive" />;
}
