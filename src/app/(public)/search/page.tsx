import { getLocale, getTranslations } from 'next-intl/server';

import { CampaignBrowser } from '@/components/CampaignBrowser';
import { SearchAnalytics } from '@/components/SearchAnalytics';
import type { Locale } from '@/lib/i18n/config';
import { kstToday } from '@/lib/kst';
import { getApplicantContext } from '@/lib/queries/applicant-context';
import { searchPublicCampaigns } from '@/lib/queries/campaigns';
import { detectThemes } from '@/lib/queries/theme-match';
import { pageMetadata } from '@/lib/seo/metadata';

// Result pages are unbounded (one per query string), so they stay out of
// the index while still passing link equity through to the campaigns.
export const metadata = pageMetadata({
  title: '캠페인 검색',
  description: '베트남 여행 체험단·기자단 캠페인을 지역·테마·유형으로 검색하세요.',
  path: '/search',
  noindex: true,
});

// Free-text campaign search results. Fed by the GNB search / mobile menu.
// Reuses CampaignBrowser (filterAxis="all") so results carry type + city +
// theme facet filters, all mirrored into the URL so back-navigation restores
// both the query and the active filters.
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const t = await getTranslations();
  const locale = (await getLocale()) as Locale;
  const params = await searchParams;
  const query = (params.q ?? '').trim();

  // No query yet — prompt. The header search bar owns the input; this page is
  // reachable directly (e.g. mobile menu → /search) so it needs its own prompt.
  if (!query) {
    return (
      <div className="container mx-auto px-4 py-8">
        <h1 className="mb-2 text-xl">{t('search.pageTitle')}</h1>
        <p className="text-muted-foreground py-16 text-center">{t('search.prompt')}</p>
      </div>
    );
  }

  // Resolve any theme-category label in the query (e.g. "맛집" → food) so those
  // campaigns surface even without the word in their text.
  const themes = detectThemes(query);
  const [campaigns, applicant] = await Promise.all([
    searchPublicCampaigns(locale, query, themes),
    getApplicantContext(),
  ]);

  return (
    <div className="container mx-auto px-4 py-8">
      <SearchAnalytics query={query} resultCount={campaigns.length} />

      <div className="mb-8">
        <h1 className="mb-2 text-xl">{t('search.resultsFor', { query })}</h1>
      </div>

      {campaigns.length === 0 ? (
        <p className="text-muted-foreground py-16 text-center">{t('search.noResults')}</p>
      ) : (
        <CampaignBrowser
          // 검색어가 바뀌면 리마운트한다. 필터 선택은 URL에서 읽으므로 리마운트가
          // 없어도 알아서 따라오지만(그게 바뀐 뒤로는 key가 필터를 위해 필요하지
          // 않다), 열려 있던 신청 다이얼로그처럼 **이전 검색 결과에 매인 로컬 상태**는
          // 새 검색어에서 살아남으면 안 된다.
          key={query}
          campaigns={campaigns}
          applicant={applicant}
          today={kstToday()}
          filterAxis="all"
          // 검색 결과는 서버가 적합도(word_similarity) 순으로 세워 보낸다. 정렬
          // 드롭다운을 열어 두면 기본값 '최신순'이 그 순위를 통째로 덮어써 검색이
          // 그냥 목록이 된다.
          sortable={false}
          showResultCount
        />
      )}
    </div>
  );
}
