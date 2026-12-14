import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale } from 'next-intl/server';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';

import { GoogleAnalytics } from '@/components/GoogleAnalytics';
import { RuntimeEnv } from '@/components/RuntimeEnv';
import { ThemeProvider } from '@/components/ThemeProvider';
import { Toaster } from '@/components/ui/sonner';
import {
  DEFAULT_OG_IMAGE,
  HOME_TITLE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_ORIGIN,
} from '@/lib/seo/metadata';

import '@/styles/index.css';

// Pretendard 가변폰트 self-host. next/font가 파일을 최적화·프리로드하고
// --font-pretendard CSS 변수를 노출한다(theme.css의 --font-sans가 이를 사용).
// 가변 축(weight 45~920)을 한 파일로 커버.
const pretendard = localFont({
  src: './fonts/PretendardVariable.woff2',
  display: 'swap',
  weight: '45 920',
  variable: '--font-pretendard',
});

export const metadata: Metadata = {
  // Canonical origin for every relative URL below (and in every route's
  // alternates.canonical / openGraph.url). Evaluated at module scope, so it
  // has to be the hardcoded constant rather than runtime-injected env.
  metadataBase: new URL(SITE_ORIGIN),
  // Keyword-bearing HOME_TITLE on the homepage; every child route fills the
  // template. Korean-only on purpose — one URL serves ko/en/vi (see lib/seo/metadata.ts).
  title: { default: HOME_TITLE, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  // Baseline preview card for anything that doesn't go through pageMetadata
  // (404 and any future route). Routes that do declare their own openGraph
  // replace this whole object, so pageMetadata restates the image itself.
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'ko_KR',
    title: HOME_TITLE,
    description: SITE_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: HOME_TITLE,
    description: SITE_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
  // Phone numbers in campaign bodies shouldn't become tap-to-call links.
  formatDetection: { telephone: false },
};

// Root layout is intentionally minimal: html/body + theme + toast portal.
// Per-audience chrome (header, nav) lives in (public)/layout.tsx and
// (admin)/layout.tsx so each group keeps its own visual identity and the
// public layout doesn't have to branch on whether to show admin chrome.
export default async function RootLayout({ children }: { children: ReactNode }) {
  // 공개 env(Supabase URL/publishable key)를 런타임에 브라우저로 전달한다.
  // NEXT_PUBLIC_ 인라인을 쓰지 않으므로 빌드가 아니라 컨테이너 런타임 값이 들어간다.
  // 빌드 프리렌더 시점엔 값이 없을 수 있어 throw하지 않고 빈 문자열 — 모든 라우트가
  // 동적 렌더(쿠키 기반)라 실제 요청은 런타임 값으로 다시 렌더된다.
  const runtimeEnv = {
    supabaseUrl: process.env.SUPABASE_URL ?? '',
    supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
  };
  // Cookie-driven locale (next-intl, no URL prefix). Messages are provided to
  // the whole tree via NextIntlClientProvider; server components read them
  // directly through getTranslations.
  const locale = await getLocale();
  // GA4 측정 ID. 런타임 env(NEXT_PUBLIC_ 미사용)라 빌드에 인라인되지 않고, 비어
  // 있으면 태그 자체를 로드하지 않는다. /admin 제외는 컴포넌트가 경로를 보고
  // 처리한다 — 루트에 두는 이유가 그것이다(GoogleAnalytics.tsx 참고).
  const gaMeasurementId = process.env.GA_MEASUREMENT_ID ?? '';
  return (
    <html lang={locale} className={pretendard.variable} suppressHydrationWarning>
      <body>
        {/* 브라우저 Supabase 클라이언트(supabase/client.ts)가 읽는 런타임 주입값.
            인라인 <script> 대신 클라이언트 컴포넌트로 대입한다 — 이유는 RuntimeEnv 참고. */}
        <RuntimeEnv value={runtimeEnv} />
        {gaMeasurementId && <GoogleAnalytics measurementId={gaMeasurementId} />}
        <NextIntlClientProvider>
          <ThemeProvider>
            {/* Shown on every screen so nobody mistakes the demo for a live service. */}
            <div className="bg-foreground text-background px-4 py-1.5 text-center text-xs">
              포트폴리오용 데모 사이트입니다 · 모든 데이터는 가상이며 주기적으로 초기화됩니다
            </div>
            {children}
            <Toaster />
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
