'use server';

import { getLocale } from 'next-intl/server';

import type { Locale } from '@/lib/i18n/config';
import { suggestCampaigns, type CampaignSuggestion } from '@/lib/queries/campaigns';
import { detectThemes } from '@/lib/queries/theme-match';

// Autocomplete for the GNB search bar — called (debounced) per keystroke from
// the client. Resolves the UI locale server-side so suggestions display in the
// user's language while still matching across all locales. Theme-category
// labels (e.g. "맛집") also surface their campaigns, matching the /search page.
export async function searchSuggestAction(query: string): Promise<CampaignSuggestion[]> {
  const locale = (await getLocale()) as Locale;
  const themes = detectThemes(query);
  return suggestCampaigns(locale, query, themes);
}
