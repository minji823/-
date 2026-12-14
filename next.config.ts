import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

// Content-Security-Policy — added after the 2026-06 incident where a
// compromised dependency injected a client-side loader that pulled an
// external payload (`tracker.js`) and beaconed to attacker domains.
//
// This policy is defence-in-depth against a repeat:
//   - script-src 'self' (no external origins, no 'unsafe-eval') means an
//     injected loader can neither fetch a remote script nor run the
//     base64+XOR `new Function()` stage it relied on.
//   - connect-src restricts beacons/DoH/C2 callouts to our own backend.
// Supabase (auth + storage + realtime) is the only third-party origin the
// browser legitimately talks to.
const SUPABASE = 'https://*.supabase.co';
const SUPABASE_WS = 'wss://*.supabase.co';

// React 19 dev mode + Turbopack HMR use eval() for debugging (callstack
// reconstruction, Fast Refresh). Grant 'unsafe-eval' in development ONLY —
// production stays eval-free so the 2026-06 loader class of attack stays blocked.
const isDev = process.env.NODE_ENV === 'development';

// Google Analytics 4 (gtag.js). These origins sit in the policy unconditionally
// even though the tag itself only loads when GA_MEASUREMENT_ID is set at
// runtime: headers() is evaluated at BUILD time and baked into
// routes-manifest.json, and the CI build has no runtime env, so making them
// conditional would silently ship a production policy that blocks GA.
//
// script-src is path-scoped to /gtag/ deliberately. Allowing the bare
// www.googletagmanager.com host would also allow `gtm.js?id=<any container>` —
// arbitrary attacker-authored JS served from an allowed origin, which is the
// very class of loader the post-incident policy exists to block. The trailing
// slash is a prefix match, so /gtag/js and its /gtag/destination companion
// loads pass while /gtm.js stays blocked.
const GA_SCRIPT = 'https://www.googletagmanager.com/gtag/';
// Hits land on www.google-analytics.com/g/collect (or region1…N.* when the
// property sits in a regional bucket); analytics.google.com serves DebugView.
const GA_CONNECT = 'https://*.google-analytics.com https://*.analytics.google.com';
// Fallback transport when sendBeacon/fetch is unavailable: the same collect
// endpoint fetched as an image.
const GA_IMG = 'https://*.google-analytics.com';
//
// 광고 기능(Google 신호 데이터·Ads 연동)을 켜면 stats.g.doubleclick.net 등이
// 추가로 필요하다 — 그 결정 없이는 여기에 넣지 않는다(GoogleAnalytics.tsx의
// consent default가 ad_storage를 denied로 두는 것과 같은 이유).

const csp = [
  `default-src 'self'`,
  `base-uri 'self'`,
  `object-src 'none'`,
  `frame-ancestors 'none'`,
  // Google Maps Embed(iframe) 허용 — theme=food_massage 상세페이지 지도. iframe src
  // 호스트는 buildMapEmbedSrc에서 하드코딩(www.google.com)되고, cross-origin이라
  // 우리 DOM/쿠키와 격리된다. script-src는 그대로라 2026-06 RCE 계열 방어 무영향.
  `frame-src https://www.google.com`,
  `form-action 'self'`,
  // 'unsafe-inline' is required for Next.js' inline bootstrap script and the
  // inline styles emitted by Tailwind/shadcn/recharts/BlockNote. 'unsafe-eval'
  // is granted in DEV ONLY (see isDev above); production stays eval-free so
  // eval/new Function-based loaders remain blocked.
  `script-src 'self' 'unsafe-inline' ${GA_SCRIPT}${isDev ? " 'unsafe-eval'" : ''}`,
  `style-src 'self' 'unsafe-inline'`,
  // picsum.photos = 데모 시드의 플레이스홀더 이미지(prisma/seed.ts). 302로
  // fastly.picsum.photos에 리다이렉트하므로 둘 다 허용. 실데이터 이미지는
  // Supabase 업로드라 위 ${SUPABASE}로 커버됨.
  `img-src 'self' data: blob: ${SUPABASE} ${GA_IMG} https://picsum.photos https://fastly.picsum.photos`,
  `font-src 'self' data:`,
  // 리턴 제출로 받은 체험 영상 재생(2026-09-16). img-src에 Supabase가 이미 있지만
  // <video>는 media-src로 갈라지므로, 이 줄이 없으면 default-src 'self'에 걸려
  // **콘솔 에러 없이 재생만 되지 않는다**. blob:은 업로드 전 길이 검사가
  // URL.createObjectURL로 만든 로컬 파일을 <video>에 물리기 때문에 필요하다.
  //
  // 2026-06 사고의 방어선(script-src / connect-src)과는 무관한 완화다 — 미디어
  // 로드는 스크립트를 실행시키지 못하고, 출처도 우리가 이미 신뢰하는 Supabase다.
  `media-src 'self' blob: ${SUPABASE}`,
  `worker-src 'self' blob:`,
  `connect-src 'self' ${SUPABASE} ${SUPABASE_WS} ${GA_CONNECT}`,
  `manifest-src 'self'`,
  `upgrade-insecure-requests`,
].join('; ');

// Admin route prefix, kept as a constant so the two X-Robots-Tag entries below
// (bare path + subtree) can't drift apart.
const ADMIN_PATH = '/admin';

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
  },
];

const nextConfig: NextConfig = {
  // E2E runs its own dev server (playwright.config.ts) next to the developer's
  // `pnpm dev`. Two `next dev` processes can't share one build dir (lock), so
  // the E2E server gets its own under .next/. Unset everywhere else.
  ...(process.env.E2E_DIST_DIR ? { distDir: process.env.E2E_DIST_DIR } : {}),
  reactStrictMode: true,
  // Don't leak the framework version to clients/scanners.
  poweredByHeader: false,
  // Emit a self-contained server bundle (.next/standalone) with only the
  // traced runtime deps, so the Docker runtime image ships `node server.js`
  // instead of the full node_modules. (Prisma's query-engine .node binary is
  // picked up by tracing via the @prisma/client dependency — verified present.)
  output: 'standalone',
  // Files read at runtime via fs (NOT import) aren't traced, so they'd be
  // missing from the standalone bundle. List them here — this is the single
  // place to add any future runtime-read asset (no Dockerfile change needed).
  // Currently: the terms/privacy markdown, read via process.cwd()/content.
  outputFileTracingIncludes: {
    '*': ['./content/**'],
  },
  // @blocknote/server-util (server-side BlockNote → HTML, see
  // lib/blocknote-html.ts) depends on @blocknote/react, which calls
  // React.createContext at module scope. Bundled into the RSC graph, `react`
  // resolves to the react-server build, which has no createContext — the build
  // fails with "c.createContext is not a function" while collecting page data.
  // Keeping the package external means Node requires it at runtime under normal
  // resolution. It also keeps its jsdom dependency out of the bundle.
  serverExternalPackages: ['@blocknote/server-util'],
  // Route Supabase Storage images through Next's optimizer: fetched from the
  // origin once, then resized (WebP) and cached on this server's disk — repeat
  // views serve locally instead of re-pulling from Supabase (egress).
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/**' },
      // 데모 시드(prisma/seed.ts)의 플레이스홀더 이미지. picsum은 302로
      // fastly.picsum.photos로 리다이렉트하므로 둘 다 허용. CSP img-src와 동일 셋.
      // 운영은 시드를 돌리지 않아 실사용은 dev 한정.
      { protocol: 'https', hostname: 'picsum.photos' },
      { protocol: 'https', hostname: 'fastly.picsum.photos' },
    ],
    // Uploads are immutable (UUID filenames) → keep optimized variants a year.
    minimumCacheTTL: 31536000,
  },
  experimental: {
    serverActions: {
      // Default is 1MB. Our uploads cap files at CAMPAIGN_IMAGE_MAX_BYTES
      // (10MB, campaign images) / INQUIRY_ATTACHMENT_MAX_BYTES (5MB, 1:1 문의
      // 첨부), so this has to clear the larger of the two — otherwise Next
      // rejects the request body before the action's own size check ever runs,
      // and the action call throws instead of returning a friendly error.
      //
      // It is deliberately ABOVE 10MB, not equal to it: the limit applies to the
      // whole request body, which carries multipart boundaries and the action
      // envelope on top of the file bytes. At exactly '10mb' a file of exactly
      // 10MB overshoots by a few hundred bytes and gets rejected — a file the
      // app told the user was allowed. The extra 1MB is that headroom.
      bodySizeLimit: '11mb',
    },
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // 어드민은 어떤 검색엔진에도 노출되지 않아야 한다. meta robots
      // ((admin)/layout.tsx)와 robots.txt Disallow도 함께 걸지만, 실질적인
      // 보증은 이 HTTP 헤더가 담당한다 — HTML 파싱에 의존하지 않으므로
      // requireAdmin()이 내보내는 리다이렉트 응답과 비-HTML 응답에도 붙고,
      // robots.txt를 무시하는 크롤러에게도 적용된다.
      //
      // Disallow만으로는 부족한 이유: Disallow는 크롤링을 막아서 크롤러가
      // 그 URL의 noindex를 읽지 못하고, 외부 링크가 걸리면 본문 없이 URL만
      // 색인될 여지가 남는다. 그 구멍을 이 헤더가 메운다.
      ...[ADMIN_PATH, `${ADMIN_PATH}/:path*`].map((source) => ({
        source,
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive, nosnippet' }],
      })),
      // 데모 사이트는 전체가 색인 대상이 아니다 — 실제 서비스로 오인되거나 가상
      // 데이터가 검색 결과에 섞이지 않게 모든 응답에 noindex를 붙인다.
      {
        source: '/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      // 공정위 표기 배너(src/lib/disclosure-banner.ts)는 외부 블로그 본문에서
      // 핫링크된다. Next는 public/ 파일에 파일명 해시가 없어 무효화가 불가능하므로
      // 기본적으로 `max-age=0`을 붙이는데, 그러면 게시물이 열릴 때마다 우리 서버로
      // 요청이 온다. immutable을 쓰지 않는 이유 — 문구가 법무 사유로 정정되면 이미
      // 발행된 게시물에도 전파돼야 해서, 일주일 뒤 재검증되도록 남겨둔다.
      {
        source: '/disclosure/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' },
          // 필수 — 없으면 네이버 블로그 에디터가 붙여넣은 배너의 원본 크기를
          // 무시하고 본문 컬럼 너비까지 늘려버린다(262px 배너가 3배 가까이 확대돼
          // 텍스트가 뭉갠다). 에디터가 이미지를 fetch해 자기 CDN으로 재호스팅하면서
          // 크기를 읽는데, 이 헤더가 없으면 그 fetch가 CORS로 막히기 때문. 2026-07-31
          // 실측으로 확인했다 — 파일을 450×100으로 키워도 증상이 같았고, 이 헤더를
          // 추가하자 262×50 그대로 표시됐다.
          //
          // 공개 임베드용 자산이라 노출되는 정보가 없고, `*`는 브라우저가 자격증명
          // 전송을 금지하므로 세션 편승도 불가능하다. 다만 이 규칙의 source를
          // 넓히거나 인증이 필요한 리소스를 /disclosure/ 아래에 두면 안 된다.
          { key: 'Access-Control-Allow-Origin', value: '*' },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
