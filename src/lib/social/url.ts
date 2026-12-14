// 소셜 URL 파서 (순수 함수, 외부 호출 없음). 인스타그램·유튜브는 공개 API로
// "실재하는 계정"을 키 없이 안정적으로 검증할 방법이 없다(IG는 비로그인 요청을
// 차단, YT 채널은 oEmbed 비대상). 따라서 여기서는 형식·핸들만 파싱하고, 계정
// 소유의 실제 검증은 OAuth 연결 흐름(src/lib/social/oauth)이 담당한다.
//
// 네이버 블로그는 RSS로 실재 검증이 가능하므로 기존 src/lib/naver-blog.ts를
// 그대로 쓴다 — 여기서 중복 처리하지 않는다(형식 검사에서 blogId 추출만 빌려 쓴다).

import { SOCIAL_PLATFORM_LABEL, type SocialPlatform } from '@/lib/domain/social';
import { extractNaverBlogId } from '@/lib/naver-blog';

// 사용자가 스킴 없이 붙여넣은 URL(`blog.naver.com/abc`)에 https://를 붙인다.
// 그대로 저장하면 파서(new URL)가 실패해 검증·수집을 건너뛰고, 화면의 <a href>가
// 현재 페이지 기준 상대 경로로 해석돼 `/admin/blog.naver.com/abc` 같은 깨진 링크가
// 된다. 이미 스킴이 있으면(http 포함) 손대지 않는다 — http는 고쳐 주지 않고
// socialUrlFormatError가 거절한다. 빈 값은 빈 값.
//
// 앱의 공유하기 문구를 통째로 붙여넣은 경우(`[블로그명] 글 제목 | 닉네임
// https://m.blog.naver.com/abc`)엔 문구 속 마지막 http(s) 주소만 꺼낸다. 주소 자체엔
// 공백이 없으므로 공백이 있을 때만 이 경로를 탄다.
export function normalizeSocialUrl(rawUrl: string): string {
  let trimmed = rawUrl.trim();
  if (/\s/.test(trimmed)) {
    const embedded = trimmed.match(/https?:\/\/\S+/gi);
    if (embedded) trimmed = embedded[embedded.length - 1];
  }
  if (!trimmed || /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

// instagram.com/{username}[/...] 에서 username 추출. p/reel/explore 등 예약
// 경로나 username 규칙(영문·숫자·.·_, 1~30자) 위반이면 null.
const IG_RESERVED = new Set([
  'p',
  'reel',
  'reels',
  'explore',
  'stories',
  'accounts',
  'about',
  'directory',
]);

export function parseInstagramUrl(rawUrl: string): { username: string } | null {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (!/(^|\.)instagram\.com$/.test(u.hostname)) return null;

  const seg = u.pathname.split('/').filter(Boolean)[0];
  if (!seg) return null;
  const username = seg.startsWith('@') ? seg.slice(1) : seg;
  if (IG_RESERVED.has(username.toLowerCase())) return null;
  if (!/^[A-Za-z0-9._]{1,30}$/.test(username)) return null;
  return { username };
}

// 유튜브 채널 URL의 여러 형태를 식별:
//   /@handle          → { kind: 'handle', value: 'handle' }
//   /channel/UCxxxx   → { kind: 'channelId', value: 'UCxxxx' }
//   /c/Name, /user/Name, /Name(legacy) → { kind: 'custom', value: 'Name' }
// youtu.be·watch 등 영상 링크는 채널이 아니므로 null.
export type YouTubeRef =
  | { kind: 'handle'; value: string }
  | { kind: 'channelId'; value: string }
  | { kind: 'custom'; value: string };

export function parseYouTubeUrl(rawUrl: string): YouTubeRef | null {
  let u: URL;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (!/(^|\.)youtube\.com$/.test(u.hostname)) return null;

  const segments = u.pathname.split('/').filter(Boolean);
  const first = segments[0];
  if (!first) return null;

  if (first.startsWith('@')) {
    // 유튜브 핸들은 한글 등 비라틴 문자도 허용한다(3~30자, 문자·숫자·._-). URL 경로에는
    // 퍼센트 인코딩돼 들어오므로 풀어서 본다 — 그대로 보면 `%EC…`가 규칙에 걸려 정상
    // 채널(`@유튜브이름`)이 형식 오류가 된다.
    let handle: string;
    try {
      handle = decodeURIComponent(first.slice(1));
    } catch {
      return null;
    }
    return /^[\p{L}\p{M}\p{N}._-]{3,30}$/u.test(handle) ? { kind: 'handle', value: handle } : null;
  }
  if (first === 'channel' && segments[1]) {
    return /^UC[A-Za-z0-9_-]{22}$/.test(segments[1])
      ? { kind: 'channelId', value: segments[1] }
      : null;
  }
  if ((first === 'c' || first === 'user') && segments[1]) {
    return { kind: 'custom', value: segments[1] };
  }
  // watch·shorts·embed 등은 채널 식별자가 아님.
  if (['watch', 'shorts', 'embed', 'playlist', 'results'].includes(first)) return null;
  // 남은 단일 세그먼트는 legacy custom URL(youtube.com/Name)로 간주.
  if (segments.length === 1) return { kind: 'custom', value: first };
  return null;
}

const SOCIAL_URL_FORMAT_ERROR: Record<SocialPlatform, string> = {
  blog: '네이버 블로그 URL만 입력할 수 있습니다. (예: https://blog.naver.com/아이디)',
  instagram: '올바른 인스타그램 프로필 URL이 아닙니다. (예: https://instagram.com/계정명)',
  youtube: '올바른 유튜브 채널 URL이 아닙니다. (예: https://youtube.com/@채널명)',
};

// 정규화된 URL(normalizeSocialUrl)의 형식 검사. 통과하면 null, 아니면 사용자에게
// 보일 문구. 제출 액션(신청·내 정보)의 차단과 폼의 인라인 표시가 같은 판정을
// 쓰도록 한 곳에 둔다. 외부 호출 없음 — 실재 여부는 collectSocial이 본다.
//   - https만 받는다. http는 정규화로 올려 주지 않고 거절한다.
//   - 블로그는 네이버 블로그만 받는다(실재 확인·지표 수집·소유권 인증이 모두
//     네이버 기준이라, 그 밖의 블로그는 검증 없이 쌓이기만 한다).
export function socialUrlFormatError(platform: SocialPlatform, url: string): string | null {
  if (!url.startsWith('https://')) {
    return `${SOCIAL_PLATFORM_LABEL[platform]} URL은 https://로 시작해야 합니다.`;
  }
  const parsed =
    platform === 'blog'
      ? extractNaverBlogId(url)
      : platform === 'instagram'
        ? parseInstagramUrl(url)
        : parseYouTubeUrl(url);
  return parsed ? null : SOCIAL_URL_FORMAT_ERROR[platform];
}
