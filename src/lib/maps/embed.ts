import type { Campaign } from '@/lib/domain';

// Google Maps Embed API — place mode. The `q` value (place_id or "업체명, 주소")
// is URL-encoded and the host is hardcoded, so admin input can only ever fill
// the query param, never redirect the iframe elsewhere. See CSP frame-src in
// next.config.ts (https://www.google.com) and the iframe render in
// CampaignDetailView (referrerpolicy is required for the key's HTTP-referrer
// restriction to work).
const EMBED_BASE = 'https://www.google.com/maps/embed/v1/place';

// Server-only: builds the map iframe src for a campaign. Returns null when the
// admin didn't turn the map on (showMap), the query is unset, or the API key isn't
// configured — the view then simply omits the map (graceful degradation, so the
// feature ships dark until GOOGLE_MAPS_EMBED_KEY is set in the runtime env).
//
// showMap을 보는 이유: 예전에는 테마(맛집·마사지·쇼핑)로 게이트했는데, 같은 테마
// 게이트가 「방문 및 예약 안내」 섹션도 함께 열어 원고료 캠페인에 방문 안내가 붙는
// 모순을 만들었다. 2026-08-13 결정으로 섹션은 유형 기준, 지도는 이 토글 기준이 됐다.
export function buildMapEmbedSrc(
  campaign: Pick<Campaign, 'showMap' | 'mapQuery'>,
  locale: string,
): string | null {
  if (!campaign.showMap || !campaign.mapQuery) return null;
  const key = process.env.GOOGLE_MAPS_EMBED_KEY;
  if (!key) return null;
  // Admins enter the raw place ID (e.g. ChIJ…). The Embed API only treats `q`
  // as a place ID when prefixed with `place_id:`, so we add it here. Tolerate a
  // value that already includes the prefix (idempotent).
  const raw = campaign.mapQuery.trim();
  const q = raw.startsWith('place_id:') ? raw : `place_id:${raw}`;
  const params = new URLSearchParams({ key, q, language: locale });
  return `${EMBED_BASE}?${params.toString()}`;
}
