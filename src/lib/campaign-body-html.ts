import type { Block } from '@blocknote/core';

import { blockNoteToFullHtml } from '@/lib/blocknote-html';
import { getCampaignBodySections, type Campaign, type CampaignBodyKey } from '@/lib/domain';

// Pre-rendered HTML for each populated body section of a campaign, keyed the
// same way the domain layer keys the sections.
export type CampaignBodyHtmlMap = Partial<Record<CampaignBodyKey, string>>;

// A section counts as present only when its column holds a non-empty block
// array. CampaignDetailView relies on a missing key meaning "no content" —
// exactly what its old `bodyDocOf` returned null for — so that the section
// (and its label) is skipped rather than rendered empty.
function bodyDocOf(campaign: Campaign, key: CampaignBodyKey): Block[] | null {
  const value = campaign[key];
  return Array.isArray(value) && value.length > 0 ? (value as Block[]) : null;
}

// Serializes every body section on the server so CampaignDetailView — a client
// component, which therefore can't render an async server component — still
// gets its content into the initial HTML. Only the sections this campaign type
// actually shows are rendered (getCampaignBodySections owns that list).
export async function renderCampaignBodyHtml(campaign: Campaign): Promise<CampaignBodyHtmlMap> {
  const sections = getCampaignBodySections(campaign.campaignType);
  const rendered = await Promise.all(
    sections.map(async ({ key }) => {
      const doc = bodyDocOf(campaign, key);
      return [key, doc ? await blockNoteToFullHtml(doc) : null] as const;
    }),
  );
  return Object.fromEntries(rendered.filter(([, html]) => html !== null));
}
