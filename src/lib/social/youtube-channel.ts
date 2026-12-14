// 유튜브 채널 실재 검증 + 공개 지표 수집 (서버 전용). 공식 API 키 없이:
//   - 채널 페이지(youtube.com/@handle | /channel/UC… | /c/…): 실존 여부(404),
//     채널명(og:title)·아바타(og:image)·채널ID·구독자수("2.66M subscribers")·
//     영상수("6K videos")
//   - 채널 RSS(feeds/videos.xml?channel_id=): 최근 15개 영상의 조회수
//     (media:statistics) → 평균 조회수 계산
// 정확한 구독자/누적 조회수는 공개되지 않아(축약·숨김) 동의 기반 OAuth의 몫이다.

import { parseAbbrevCount } from '@/lib/domain/verified-social';

import { parseYouTubeUrl, type YouTubeRef } from './url';

const TIMEOUT_MS = 8000;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

export interface YouTubeChannelInfo {
  channelId: string | null;
  title: string;
  handle: string | null; // @handle (알 수 있을 때만)
  imageUrl: string | null;
  subscribers: number | null;
  subscribersText: string | null; // 축약 원문 (예: "2.66M")
  videoCount: number | null;
  avgViews: number | null; // 최근 영상 평균 조회수 (RSS)
}

export type YouTubeChannelCheck =
  | ({ status: 'ok' } & YouTubeChannelInfo)
  | { status: 'not_found' }
  | { status: 'not_youtube' } // 유튜브 채널 URL 형식이 아님 — 검증 대상 아님
  | { status: 'unknown' }; // 네트워크 오류·해석 불가 — soft(막지 않음)

export async function validateYouTubeChannel(rawUrl: string): Promise<YouTubeChannelCheck> {
  const ref = parseYouTubeUrl(rawUrl);
  if (!ref) return { status: 'not_youtube' };

  let pathname: string;
  try {
    pathname = new URL(rawUrl.trim()).pathname;
  } catch {
    return { status: 'not_youtube' };
  }

  // 채널 페이지로 실존 + 지표 수집. 없는 채널은 404.
  let res: Response;
  try {
    res = await fetch(`https://www.youtube.com${pathname}`, {
      headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return { status: 'unknown' };
  }
  if (res.status === 404) return { status: 'not_found' };
  if (!res.ok) return { status: 'unknown' };

  const html = await res.text().catch(() => '');
  const title = html.match(/<meta property="og:title" content="([^"]*)"/)?.[1]?.trim() ?? '';
  // 동의 인터스티셜 등으로 og:title을 못 뽑으면 막지 않고 soft 처리.
  if (!title) return { status: 'unknown' };

  // 채널ID는 페이지마다 위치가 달라(@handle 페이지엔 channelId가 없음) 여러
  // 키와 canonical /channel/UC… 링크를 차례로 시도한다.
  const channelId =
    html.match(/"(?:channelId|externalId|browseId)":"(UC[\w-]+)"/)?.[1] ??
    html.match(/\/channel\/(UC[\w-]+)/)?.[1] ??
    (ref.kind === 'channelId' ? ref.value : null);
  const imageUrl = html.match(/<meta property="og:image" content="([^"]*)"/)?.[1]?.trim() ?? null;
  const subscribersText = html.match(/"content":"([\d.,]+[KMB]?) subscribers"/i)?.[1] ?? null;
  const videoCountText = html.match(/"content":"([\d.,]+[KMB]?) videos?"/i)?.[1] ?? null;
  const handle = ref.kind === 'handle' ? `@${ref.value}` : null;

  // RSS로 최근 영상 평균 조회수 (channelId를 알 때만).
  const avgViews = channelId ? await fetchAvgViews(channelId) : null;

  return {
    status: 'ok',
    channelId,
    title,
    handle,
    imageUrl,
    subscribers: parseAbbrevCount(subscribersText),
    subscribersText,
    videoCount: parseAbbrevCount(videoCountText),
    avgViews,
  };
}

// 채널 RSS의 최근 영상 조회수(media:statistics) 평균. 실패 시 null(soft).
async function fetchAvgViews(channelId: string): Promise<number | null> {
  let res: Response;
  try {
    res = await fetch(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
      {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: 'no-store',
      },
    );
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const xml = await res.text().catch(() => '');
  const views: number[] = [];
  for (const m of xml.matchAll(/<media:statistics views="(\d+)"/g)) {
    views.push(Number(m[1]));
  }
  if (views.length === 0) return null;
  return Math.round(views.reduce((a, b) => a + b, 0) / views.length);
}

// 다른 모듈에서 채널 URL 형식 파싱이 필요할 때를 위한 재노출.
export type { YouTubeRef };
