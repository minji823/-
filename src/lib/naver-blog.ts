// 네이버 블로그 URL 검증 (서버 전용). 외부 공식 API는 블로그 통계를 제공하지
// 않지만, 공개 RSS(`rss.blog.naver.com/{blogId}.xml`)로 블로그 메타를 가볍게
// 확인할 수 있다.
//
// 주의: RSS는 "공개 글이 있는" 블로그만 채워서 내려준다. 글이 없거나(신규
// 블로그) RSS를 끈 블로그는 실재하더라도 빈 <title/> 스켈레톤(약 327B)을 준다.
// 따라서 RSS가 비면 그것만으로 "없는 블로그"로 단정하지 않고, 모바일 페이지의
// og:title로 실재 여부를 한 번 더 확인한다:
//   - 없는 blogId  → og:title이 정확히 "네이버 블로그"
//   - 있는 blogId  → "메르의 블로그 : 네이버 블로그" / "{id}님의 블로그 : 네이버 블로그"

const RSS_TIMEOUT_MS = 8000;
const UA = 'Mozilla/5.0 (compatible; CampaignHubDemo/1.0)';
// 모바일 페이지는 일반 브라우저 UA로 요청해야 안정적으로 메타를 내려준다.
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

// blog.naver.com/{blogId}[/...], m.blog.naver.com/{blogId}, ?blogId={id} 형태에서
// blogId를 추출. 네이버 블로그 호스트가 아니면 null.
export function extractNaverBlogId(rawUrl: string): string | null {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (!/(^|\.)blog\.naver\.com$/.test(u.hostname)) return null;

  const byQuery = u.searchParams.get('blogId');
  if (byQuery) return byQuery;

  const seg = u.pathname.split('/').filter(Boolean)[0];
  // PostView.naver / PostList.naver 같은 라우트 세그먼트는 제외.
  if (!seg || seg.includes('.')) return null;
  return seg;
}

// RSS 채널/항목에서 뽑은 블로그 메타. 방문자수·팔로워·전체 글 수는 RSS에
// 없다(글 목록은 최근 ~50개로 capped → recentPostCount는 "최근 N개").
export interface NaverBlogInfo {
  blogId: string;
  blogTitle: string;
  description: string | null;
  imageUrl: string | null;
  latestPostAt: string | null; // RFC822 원문 (클라이언트에서 포맷)
  recentPostCount: number;
  // 아래 셋은 모바일 페이지에 박힌 JSON에서 온다(fetchBlogStats).
  dailyVisitors: number | null; // 오늘 방문자
  totalVisitors: number | null; // 누적 방문자
  neighbors: number | null; // 이웃 수
}

export type NaverBlogCheck =
  | ({ status: 'ok' } & NaverBlogInfo)
  | { status: 'not_found'; blogId: string }
  | { status: 'not_naver' } // 네이버 블로그 호스트가 아님 — 검증 대상 아님
  | { status: 'unknown'; blogId: string }; // 네트워크 오류 등 — 판별 불가(soft)

const cdataTag = (src: string, tag: string): string | null => {
  const m = src.match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`));
  const v = m?.[1]?.trim();
  return v ? v : null;
};

export async function validateNaverBlogUrl(rawUrl: string): Promise<NaverBlogCheck> {
  const blogId = extractNaverBlogId(rawUrl);
  if (!blogId) return { status: 'not_naver' };

  // 1) RSS — 공개 글이 있는 블로그는 채널 메타·최근 글까지 한 번에 받는다.
  const info = await fetchRssInfo(blogId);
  if (info) {
    // 통계는 RSS에 없어 모바일 페이지를 한 번 더 받는다.
    const page = await fetchBlogPage(blogId);
    return { status: 'ok', ...info, ...statsOf(page) };
  }

  // 2) RSS가 비었거나(글 없음·RSS 비활성) 오류 → 모바일 페이지 og:title로 실재
  //    확인. 페이지가 "없는 블로그"라고 단정할 때만 not_found, 확인 불가는 soft.
  //    통계도 **같은 응답**에서 뽑는다 — 예전에는 별도 엔드포인트를 한 번 더
  //    때렸는데, 이제 출처가 같아 요청 하나로 끝난다.
  const page = await fetchBlogPage(blogId);
  if (page.status === 'exists') {
    return {
      status: 'ok',
      blogId,
      blogTitle: page.title ?? `${blogId}님의 블로그`,
      description: null,
      imageUrl: page.imageUrl,
      latestPostAt: null,
      recentPostCount: 0, // RSS가 비어 최근 글 수를 알 수 없음(UI에서 미표시).
      ...statsOf(page),
    };
  }
  if (page.status === 'not_found') return { status: 'not_found', blogId };
  // RSS·페이지 모두 확인 불가 → 멀쩡한 블로그를 막지 않도록 soft pass.
  return { status: 'unknown', blogId };
}

// 페이지 조회 결과에서 통계 세 값만 꺼낸다. 실패·미존재면 전부 null.
function statsOf(page: PageResult): BlogStats {
  return page.status === 'exists'
    ? page.stats
    : { dailyVisitors: null, totalVisitors: null, neighbors: null };
}

// RSS에서 블로그 메타를 뽑는다(통계 제외 — 그건 모바일 페이지에서). 글이 없거나
// RSS가 꺼져 채널 제목이 비면 null(= RSS로는 판별 불가)을 반환해 호출자가
// 페이지 확인으로 넘어가게 한다.
async function fetchRssInfo(blogId: string): Promise<Omit<NaverBlogInfo, keyof BlogStats> | null> {
  let res: Response;
  try {
    res = await fetch(`https://rss.blog.naver.com/${encodeURIComponent(blogId)}.xml`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  const xml = await res.text().catch(() => '');
  // 채널 메타는 첫 <item> 이전 구간에서 추출(글 항목의 동일 태그와 섞이지 않게).
  const itemIdx = xml.indexOf('<item>');
  const channelPart = itemIdx >= 0 ? xml.slice(0, itemIdx) : xml;

  const blogTitle = cdataTag(channelPart, 'title');
  if (!blogTitle) return null;

  const imageBlock = channelPart.match(/<image>[\s\S]*?<\/image>/)?.[0] ?? '';
  const latestPostAt = xml.match(/<item>[\s\S]*?<pubDate>([^<]+)<\/pubDate>/)?.[1]?.trim() ?? null;

  return {
    blogId,
    blogTitle,
    description: cdataTag(channelPart, 'description'),
    imageUrl: cdataTag(imageBlock, 'url')?.replace(/^http:/, 'https:') ?? null,
    latestPostAt,
    recentPostCount: (xml.match(/<item>/g) ?? []).length,
  };
}

// 소유권 인증용 — 블로그의 공개 텍스트를 최대한 모아 하나의 문자열로 돌려준다.
// 소개란(RSS 채널 description) + 최근 글 제목·요약(RSS item) + 모바일 페이지
// HTML(og:description 등)을 합친다. 둘 다 실패하면 null. 호출자가 이 텍스트에서
// 인증 코드를 찾는다(blogTextContainsCode).
export async function fetchNaverBlogPublicText(blogId: string): Promise<string | null> {
  const parts: string[] = [];

  try {
    const rss = await fetch(`https://rss.blog.naver.com/${encodeURIComponent(blogId)}.xml`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (rss.ok) parts.push(await rss.text().catch(() => ''));
  } catch {
    // ignore — 모바일 페이지로 폴백.
  }

  try {
    const page = await fetch(`https://m.blog.naver.com/${encodeURIComponent(blogId)}`, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (page.ok) parts.push(await page.text().catch(() => ''));
  } catch {
    // ignore
  }

  const combined = parts.join('\n').trim();
  return combined ? combined : null;
}

export interface BlogStats {
  dailyVisitors: number | null;
  totalVisitors: number | null;
  neighbors: number | null;
}

type PageResult =
  | { status: 'exists'; title: string | null; imageUrl: string | null; stats: BlogStats }
  | { status: 'not_found' }
  | { status: 'error' };

// 모바일 블로그 페이지 한 번으로 ① 실재 여부 ② 제목·대표 이미지 ③ 방문자 통계를
// 모두 얻는다.
//
// 실재 판별은 og:title — 없는 blogId는 정확히 "네이버 블로그", 있는 blogId는
// "… : 네이버 블로그" 형태다.
//
// 통계는 페이지에 박힌 하이드레이션 JSON에서 뽑는다. 예전에는 전용 엔드포인트
// (`NVisitorgp4Ajax.naver`)를 썼는데 **2026-09-21 확인 결과 폐기됐다** — 활성
// 블로그를 포함해 모든 blogId에 204/0바이트를 준다(Referer·모바일 호스트·대체
// 경로 모두 실패). 그동안 이 실패가 null로 조용히 삼켜져 방문자수가 아무에게도
// 수집되지 않고 있었다.
async function fetchBlogPage(blogId: string): Promise<PageResult> {
  let res: Response;
  try {
    res = await fetch(`https://m.blog.naver.com/${encodeURIComponent(blogId)}`, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return { status: 'error' };
  }
  if (!res.ok) return { status: 'error' };

  const html = await res.text().catch(() => '');
  const ogTitle = html.match(/<meta property="og:title" content="([^"]*)"/)?.[1]?.trim() ?? '';
  if (!ogTitle) return { status: 'error' };
  if (ogTitle === '네이버 블로그') return { status: 'not_found' };

  // "메르의 블로그 : 네이버 블로그" → "메르의 블로그".
  const title = ogTitle.replace(/\s*:\s*네이버 블로그\s*$/, '').trim() || null;
  const imageUrl =
    html
      .match(/<meta property="og:image" content="([^"]*)"/)?.[1]
      ?.trim()
      ?.replace(/^http:/, 'https:') ?? null;
  return { status: 'exists', title, imageUrl, stats: parseBlogStats(html) };
}

// 하이드레이션 JSON에서 통계 세 값을 꺼낸다.
//
// **필드 이름을 정확히 집어야 한다.** 같은 블롭에 `todayVisitor`·`totalVisitor`
// 라는 비슷한 이름이 따로 있는데 그건 *보는 사람* 기준이라 비로그인 조회에서는
// 언제나 0이다. 우리가 원하는 건 블로그 주인의 값인 `dayVisitorCount`·
// `totalVisitorCount`·`subscriberCount`다.
function parseBlogStats(html: string): BlogStats {
  const num = (key: string): number | null => {
    const m = html.match(new RegExp(`"${key}":(\\d+)`));
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
  };
  return {
    dailyVisitors: num('dayVisitorCount'),
    totalVisitors: num('totalVisitorCount'),
    neighbors: num('subscriberCount'),
  };
}

// ---------------------------------------------------------------------------
// 글 단위 조회 — 리턴 콘텐츠 키워드 검사
// ---------------------------------------------------------------------------

// 네이버 블로그 **글** URL에서 blogId + logNo를 뽑는다. 글이 아닌 블로그 홈
// (blog.naver.com/{id})은 logNo가 없어 null.
//   blog.naver.com/{id}/{logNo}
//   m.blog.naver.com/{id}/{logNo}
//   blog.naver.com/PostView.naver?blogId={id}&logNo={logNo}
export function extractNaverPostRef(rawUrl: string): { blogId: string; logNo: string } | null {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (!/(^|\.)blog\.naver\.com$/.test(u.hostname)) return null;

  const queryBlogId = u.searchParams.get('blogId');
  const queryLogNo = u.searchParams.get('logNo');
  if (queryBlogId && queryLogNo && /^\d+$/.test(queryLogNo)) {
    return { blogId: queryBlogId, logNo: queryLogNo };
  }

  const [first, second] = u.pathname.split('/').filter(Boolean);
  if (!first || first.includes('.') || !second || !/^\d+$/.test(second)) return null;
  return { blogId: first, logNo: second };
}

export type NaverPostFetch =
  // 페이지 HTML은 들고 가지 않고 필요한 값만 뽑아 돌려준다(96KB짜리라 호출부까지 들고 갈
  // 이유가 없다). 키워드 검사는 제목만, 운영팀 시트 기록(return-sheet-sync)은 셋 다 쓴다.
  | {
      status: 'ok';
      title: string;
      // 작성자 닉네임(naverblog:nickname). 운영팀 시트의 「KOL」 칸이 이 값이다.
      nickname: string | null;
      // 페이지에 **절대 날짜로** 적힌 발행일(KST 달력 날짜 "YYYY-MM-DD"). 최근 글은
      // 「8시간 전」처럼 상대 표기라 null — 그때는 fetchNaverPostDateFromRss로 보완한다.
      publishedDate: string | null;
    }
  | { status: 'not_post' } // 네이버 블로그 글 URL이 아님 — 검사 대상 아님
  | { status: 'not_found' } // 삭제·비공개
  | { status: 'error' }; // 네트워크·차단 등 판별 불가(soft)

// 글 페이지의 og:title로 제목을 얻는다. 모바일 페이지가 데스크톱보다 가볍고
// iframe 없이 메타를 바로 내려줘서 안정적이다(fetchBlogPage와 같은 이유).
export async function fetchNaverPost(rawUrl: string): Promise<NaverPostFetch> {
  const ref = extractNaverPostRef(rawUrl);
  if (!ref) return { status: 'not_post' };

  let res: Response;
  try {
    res = await fetch(
      `https://m.blog.naver.com/${encodeURIComponent(ref.blogId)}/${encodeURIComponent(ref.logNo)}`,
      {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
        cache: 'no-store',
      },
    );
  } catch {
    return { status: 'error' };
  }
  if (res.status === 404) return { status: 'not_found' };
  if (!res.ok) return { status: 'error' };

  const html = await res.text().catch(() => '');
  const ogTitle = html.match(/<meta property="og:title" content="([^"]*)"/)?.[1]?.trim() ?? '';
  if (!ogTitle) return { status: 'error' };
  // 삭제·비공개 글은 글 제목 대신 블로그 홈 메타("… : 네이버 블로그")로 떨어진다.
  if (ogTitle === '네이버 블로그' || /\s:\s네이버 블로그$/.test(ogTitle)) {
    return { status: 'not_found' };
  }
  const nickname = html.match(/<meta property="naverblog:nickname" content="([^"]*)"/)?.[1]?.trim();
  return {
    status: 'ok',
    title: decodeHtmlEntities(ogTitle),
    nickname: nickname ? decodeHtmlEntities(nickname) : null,
    publishedDate: parsePostPageDate(html),
  };
}

// 글 페이지의 발행일 표기: <p class="blog_date"><span class="txt">2026. 1. 4. 22:35</span>.
// 최근 글은 같은 자리에 「8시간 전」이 들어가므로 절대 날짜 꼴일 때만 읽는다.
function parsePostPageDate(html: string): string | null {
  const text = html.match(/class="blog_date">\s*<span[^>]*>([^<]*)</)?.[1] ?? '';
  const m = text.match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\./);
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

// 블로그 RSS에서 특정 글의 발행일(KST 달력 날짜 "YYYY-MM-DD")을 찾는다. RSS는 최근 글
// 수십 건만 담으므로 페이지가 상대 표기(「N시간 전」)를 주는 최근 글의 보완용이다.
// 글은 <guid>https://blog.naver.com/{id}/{logNo}</guid>로 짚는다(<link>엔 추적 쿼리가 붙는다).
// 찾지 못하거나 조회가 실패하면 null — 호출부가 칸을 비운다.
export async function fetchNaverPostDateFromRss(ref: {
  blogId: string;
  logNo: string;
}): Promise<string | null> {
  let xml: string;
  try {
    const res = await fetch(`https://rss.blog.naver.com/${encodeURIComponent(ref.blogId)}.xml`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    xml = await res.text();
  } catch {
    return null;
  }
  for (const item of xml.split('<item>').slice(1)) {
    const guid = item.match(/<guid[^>]*>([^<]*)<\/guid>/)?.[1] ?? '';
    if (!guid.endsWith(`/${ref.logNo}`)) continue;
    const pubDate = item.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1];
    const at = pubDate ? new Date(pubDate) : null;
    if (!at || Number.isNaN(at.getTime())) return null;
    // pubDate는 +0900 오프셋을 달고 오지만, 서버 시간대와 무관하게 KST 날짜로 고정한다.
    return new Date(at.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  }
  return null;
}

// 여러 글을 한 번에 조회한다. 후기 URL이 최대 10건이 되면서(2026-08-14) 직렬로
// 돌리면 URL당 8초 타임아웃 × 10 = 80초라 서버리스 실행 한도를 넘는다.
//
// 규칙 셋:
//   · 같은 URL은 한 번만 요청하고 결과를 되붙인다
//   · 동시 요청 수를 제한한다 — 네이버 쪽에서 봇으로 보이지 않게
//   · **전체 예산을 넘으면 남은 건은 아예 요청하지 않고 error로 채운다.** error는
//     호출부에서 `unknown`(판정 불가)으로 매핑되고, unknown은 이미 "제출을 막지 않고
//     사람이 확인한다"는 뜻이라 새 상태를 만들 필요가 없다. 느린 것보다 늦게라도
//     화면이 뜨는 편이 낫다.
const POSTS_CONCURRENCY = 4;
const POSTS_BUDGET_MS = 12_000;

export async function fetchNaverPostsBounded(
  urls: readonly string[],
  opts?: { concurrency?: number; budgetMs?: number },
): Promise<NaverPostFetch[]> {
  const concurrency = opts?.concurrency ?? POSTS_CONCURRENCY;
  const deadline = Date.now() + (opts?.budgetMs ?? POSTS_BUDGET_MS);

  const unique = [...new Set(urls)];
  const byUrl = new Map<string, NaverPostFetch>();
  let next = 0;

  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= unique.length) return;
      const url = unique[i];
      byUrl.set(url, Date.now() >= deadline ? { status: 'error' } : await fetchNaverPost(url));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker));

  return urls.map((url) => byUrl.get(url) ?? { status: 'error' });
}

// 블로그 주인의 닉네임. 운영팀 예약 현황 시트의 「활동명」 칸이 이 값이다(2026-11-20
// 확인 — 시트에 손으로 적힌 활동명과 같다). 모바일 블로그 홈의 하이드레이션 JSON
// `"nickName"`을 먼저 보고, 없으면 RSS 글의 <author>로 보완한다(글이 있어야 채워진다).
// 둘 다 못 읽으면 null — 호출부가 빈칸으로 둔다.
export async function fetchNaverBlogNickname(blogId: string): Promise<string | null> {
  try {
    const page = await fetch(`https://m.blog.naver.com/${encodeURIComponent(blogId)}`, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (page.ok) {
      const html = await page.text().catch(() => '');
      const raw = html.match(/"nickName":("(?:[^"\\]|\\.)*")/)?.[1];
      if (raw) {
        // JSON 문자열 그대로라 \uXXXX 이스케이프를 JSON.parse로 푼다.
        const nickname = (JSON.parse(raw) as string).trim();
        if (nickname) return nickname;
      }
    }
  } catch {
    // ignore — RSS로 폴백.
  }

  try {
    const rss = await fetch(`https://rss.blog.naver.com/${encodeURIComponent(blogId)}.xml`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (rss.ok) {
      const xml = await rss.text().catch(() => '');
      const author = xml.match(/<author>(?:<!\[CDATA\[)?([^<\]]*)/)?.[1]?.trim();
      if (author) return decodeHtmlEntities(author);
    }
  } catch {
    // ignore
  }
  return null;
}

// og:title은 &amp; 같은 엔티티가 그대로 들어온다. 키워드 대조 전에 되돌린다 —
// 제목에 "A&B"가 있는데 "A&amp;B"로 비교하면 어긋난다.
function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}
