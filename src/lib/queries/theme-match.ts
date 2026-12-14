import { THEMES, type Theme } from '@/lib/domain';

import enMessages from '../../../i18n/messages/en.json';
import koMessages from '../../../i18n/messages/ko.json';
import viMessages from '../../../i18n/messages/vi.json';

function norm(s: string): string {
  return s.trim().toLowerCase();
}

// Reverse lookup: normalized theme label (in ANY locale) → theme enum key.
// Built from the generated message JSONs directly rather than via
// getTranslations, because our getRequestConfig resolves messages from the
// cookie and ignores an explicit locale — so a runtime call can only see the
// current locale's labels. Reading the files gives all-locale coverage (a
// Korean-locale user can still find "food" by typing "Restaurants").
const THEME_BY_LABEL: Record<string, Theme> = (() => {
  const map: Record<string, Theme> = {};
  for (const messages of [koMessages, enMessages, viMessages]) {
    const themeLabels = (messages as { enums?: { theme?: Record<string, string> } }).enums?.theme;
    if (!themeLabels) continue;
    for (const theme of THEMES) {
      const label = themeLabels[theme];
      if (typeof label === 'string' && label.trim()) map[norm(label)] = theme;
    }
  }
  return map;
})();

// Maps a search query to a theme enum key when it equals a theme label in any
// locale — e.g. "맛집" / "Restaurants" / "Nhà hàng" → food. Lets users find
// campaigns by theme category even when the word isn't in the campaign's
// title/intro. OR-ed into campaign search as a structured `theme` filter.
export function detectThemes(query: string): Theme[] {
  const theme = THEME_BY_LABEL[norm(query)];
  return theme ? [theme] : [];
}
