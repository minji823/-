import type { Block } from '@blocknote/core';

import { CampaignBodyHtml } from '@/components/CampaignBodyHtml';
import { blockNoteToFullHtml } from '@/lib/blocknote-html';

// Read-only render of a BlockNote doc, on the server. This used to mount a real
// BlockNote editor in the browser via next/dynamic({ ssr: false }) because
// useCreateBlockNote touches `window` — which left 공지 본문 and FAQ 답변 out of
// the server HTML entirely. Serializing server-side puts that content in the
// initial response (Naver's crawler barely executes JS) and drops the editor
// bundle from the client on every read-only page.
//
// Used by the server pages (공지 상세, FAQ). /campaigns/[id] can't use this —
// CampaignDetailView is a client component, so its page pre-renders each
// section with renderCampaignBodyHtml and passes CampaignBodyHtml the strings.
export async function CampaignBodyView({ doc }: { doc: Block[] }) {
  if (!doc || doc.length === 0) return null;
  return <CampaignBodyHtml html={await blockNoteToFullHtml(doc)} />;
}
