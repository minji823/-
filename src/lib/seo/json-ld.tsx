import { SEO_LOCALE, SITE_NAME, SITE_ORIGIN } from '@/lib/seo/metadata';

// Structured data. `application/ld+json` is data, not an executable script, so
// the CSP script-src allowlist (next.config.ts) doesn't apply to it.
//
// JSON.stringify alone is NOT safe inside <script>. It doesn't escape `<`, so a
// value containing `</script>` closes the element and whatever follows is
// parsed as HTML — e.g. a campaign title `</script><script>…` (brands author
// titles) becomes stored XSS, and the CSP's 'unsafe-inline' lets it run.
// serializeJsonForScript escapes the characters that matter in that context;
// the output is still valid JSON that parses back to the same value.
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonForScript(data) }}
    />
  );
}

// `<` `>` `&` → \u escapes so no tag or comment (`</script>`, `<!--`) can form;
// U+2028/U+2029 too, as they end lines in pre-ES2019 JS parsers.
const SCRIPT_UNSAFE: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

export function serializeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => SCRIPT_UNSAFE[c]);
}

// Organization + WebSite for the homepage. The demo has no legal entity, so the
// organization carries only the service name. Locale is pinned to ko for the
// same reason as the rest of our metadata (see lib/seo/metadata.ts).
export async function organizationJsonLd(): Promise<Record<string, unknown>> {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE_ORIGIN}/#organization`,
        name: SITE_NAME,
        url: SITE_ORIGIN,
        logo: `${SITE_ORIGIN}/icons/logo/logo.svg`,
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_ORIGIN}/#website`,
        name: SITE_NAME,
        url: SITE_ORIGIN,
        inLanguage: SEO_LOCALE,
        publisher: { '@id': `${SITE_ORIGIN}/#organization` },
        // Lets search engines offer a site-search box straight to /search.
        potentialAction: {
          '@type': 'SearchAction',
          target: {
            '@type': 'EntryPoint',
            urlTemplate: `${SITE_ORIGIN}/search?q={search_term_string}`,
          },
          'query-input': 'required name=search_term_string',
        },
      },
    ],
  };
}

// Breadcrumbs. Widely supported and hard to get wrong, unlike marking a
// campaign itself as an Event/Offer — the schema fit there is arguable, so we
// deliberately don't. `items` is ordered root-first; pass paths, not URLs.
export function breadcrumbJsonLd(items: { name: string; path: string }[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(({ name, path }, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: `${SITE_ORIGIN}${path}`,
    })),
  };
}
