// URL 하나를 검증·수집해 저장용 VerifiedSocial 스냅샷으로 변환 (서버 전용).
// 내 정보 저장(updateMyProfileAction)과 새로고침(refreshMySocialProfilesAction)이
// 공유한다.
//
// 네이버 블로그·유튜브는 실재 검증 + 공개 지표 수집을 한다(RSS·채널 페이지로
// 안정적). 인스타그램은 서버에서 안정적으로 긁을 수 없고(데이터센터 IP 차단·ToS
// 위반) 정확한 지표는 OAuth 동의가 필요해, 별도 기능으로 준비 중 — 지금은 URL
// 형식만 검사하고 핸들만 보관한다.

import { SOCIAL_PLATFORM_LABEL, type SocialPlatform } from '@/lib/domain/social';
import type { VerifiedSocial, VerifiedSocialMap } from '@/lib/domain/verified-social';
import { validateNaverBlogUrl } from '@/lib/naver-blog';

import { parseInstagramUrl, socialUrlFormatError } from './url';
import { validateYouTubeChannel } from './youtube-channel';

// ok        — 저장 가능한 스냅샷. 블로그·유튜브는 실재 확인됨(verified=true),
//             인스타그램은 형식만 확인됨(verified=false, 지표 없음).
// not_found — 해당 플랫폼에 그런 블로그/채널 없음(저장 차단).
// not_format— URL이 그 플랫폼 형식이 아님(저장 차단). 블로그는 네이버 블로그가
//             아니면 여기에 든다.
// soft      — 네트워크 오류·검증 불가. URL은 살리되 verified=false로 저장.
export type CollectResult =
  | { status: 'ok'; verified: VerifiedSocial }
  | { status: 'not_found' }
  | { status: 'not_format' }
  | { status: 'soft'; verified: VerifiedSocial };

const base = (platform: SocialPlatform, url: string, verified: boolean): VerifiedSocial => ({
  platform,
  url,
  verified,
  verifiedAt: new Date().toISOString(),
  title: null,
  handle: null,
  imageUrl: null,
  followers: null,
  following: null,
  posts: null,
  subscribers: null,
  subscribersText: null,
  avgViews: null,
  videoCount: null,
  dailyVisitors: null,
  totalVisitors: null,
  neighbors: null,
  recentPostCount: null,
  latestPostAt: null,
});

export async function collectSocial(platform: SocialPlatform, url: string): Promise<CollectResult> {
  if (platform === 'blog') {
    const c = await validateNaverBlogUrl(url);
    // 블로그는 네이버 블로그만 받는다(socialUrlFormatError와 같은 판정).
    if (c.status === 'not_naver') return { status: 'not_format' };
    if (c.status === 'unknown') return { status: 'soft', verified: base('blog', url, false) };
    if (c.status === 'not_found') return { status: 'not_found' };
    return {
      status: 'ok',
      verified: {
        ...base('blog', url, true),
        title: c.blogTitle,
        imageUrl: c.imageUrl,
        dailyVisitors: c.dailyVisitors,
        totalVisitors: c.totalVisitors,
        neighbors: c.neighbors,
        recentPostCount: c.recentPostCount,
        latestPostAt: c.latestPostAt,
      },
    };
  }

  if (platform === 'instagram') {
    // 형식만 확인 — 존재·지표는 수집하지 않는다(verified=false). 핸들만 보관.
    const parsed = parseInstagramUrl(url);
    if (!parsed) return { status: 'not_format' };
    const handle = `@${parsed.username}`;
    return { status: 'ok', verified: { ...base('instagram', url, false), title: handle, handle } };
  }

  // youtube — 실재 검증 + 공개 지표 수집.
  const c = await validateYouTubeChannel(url);
  if (c.status === 'not_youtube') return { status: 'not_format' };
  if (c.status === 'not_found') return { status: 'not_found' };
  if (c.status === 'unknown') return { status: 'soft', verified: base('youtube', url, false) };
  return {
    status: 'ok',
    verified: {
      ...base('youtube', url, true),
      title: c.title,
      handle: c.handle,
      imageUrl: c.imageUrl,
      subscribers: c.subscribers,
      subscribersText: c.subscribersText,
      avgViews: c.avgViews,
      videoCount: c.videoCount,
    },
  };
}

const NOT_FOUND_ERROR: Record<SocialPlatform, string> = {
  blog: '존재하지 않는 네이버 블로그 URL입니다. 다시 확인해주세요.',
  instagram: '존재하지 않는 인스타그램 계정입니다. 다시 확인해주세요.',
  youtube: '존재하지 않는 유튜브 채널입니다. 다시 확인해주세요.',
};

export type SubmitCollectResult =
  | { ok: false; error: string }
  | { ok: true; verified: VerifiedSocial };

// 제출 경로(신청·내 정보 저장) 공용 — 정규화된 URL을 형식 검사한 뒤 실재를
// 확인한다. 형식이 틀리거나 없다고 확인되면 막을 문구를, 아니면 스냅샷을 돌려준다.
//
// 조회 자체가 실패한 경우(soft — 네트워크 오류·응답 파싱 실패)는 URL에 따라 다르다.
//   - 새로 입력했거나 바꾼 URL: 막고 다시 시도하게 한다. 검증 안 된 주소가 저장되면
//     관리자가 사후에 확인·재요청해야 한다.
//   - 이미 저장돼 스냅샷이 있는 URL(prior.url === url): 그 스냅샷으로 통과시킨다.
//     네이버·유튜브가 페이지 구조를 바꾸거나 서버 IP를 막으면 재시도로 풀리지 않는
//     실패가 이어지는데, 그때 이름만 고친 내 정보 저장까지 막히면 안 된다. 막히는
//     범위를 "새 URL을 입력하는 사람"으로 좁힌다.
export async function collectSocialForSubmit(
  platform: SocialPlatform,
  url: string,
  prior?: VerifiedSocial,
): Promise<SubmitCollectResult> {
  const formatError = socialUrlFormatError(platform, url);
  if (formatError) return { ok: false, error: formatError };
  const result = await collectSocial(platform, url);
  if (result.status === 'not_found') return { ok: false, error: NOT_FOUND_ERROR[platform] };
  // 위 형식 검사와 같은 파서로 판정하므로 여기 오지 않는다. 타입을 닫기 위한 방어.
  if (result.status === 'not_format') {
    return { ok: false, error: `${SOCIAL_PLATFORM_LABEL[platform]} URL을 다시 확인해주세요.` };
  }
  if (result.status === 'soft') {
    if (prior && prior.url === url) return { ok: true, verified: prior };
    return {
      ok: false,
      error: `${SOCIAL_PLATFORM_LABEL[platform]} 확인에 실패했습니다. 잠시 후 다시 시도해주세요.`,
    };
  }
  return { ok: true, verified: result.verified };
}

// 새로고침/자동 갱신(cron) 공용 — 저장된 URL들로 verifiedSocials 스냅샷을 다시
// 만든다. URL 자체는 건드리지 않고 수치만 최신으로 채운다.
//
// **조회에 실패한 항목은 이전 스냅샷을 그대로 둔다**(prior, 같은 URL일 때만).
// 예전에는 실패를 verified=false로 떨어뜨렸는데, 네트워크 오류나 일시 차단으로도
// 그렇게 되어 "새로고침을 눌렀더니 초록 「인증됨」이 사라졌다"가 됐다 — 사용자가
// 한 일은 최신화 요청뿐인데 상태가 나빠지는 건 납득되지 않는다. 저장 경로
// (updateMyProfileAction)가 soft 결과에 쓰는 규칙과 같다.
//
// 대가: 실제로 사라진 계정도 인증된 채로 남는다. 그건 여기서 급히 판정할 일이
// 아니라 크론이 반복 조회하며 정리할 몫이다(사용자가 버튼을 누른 그 순간의
// 일시적 실패와 구분할 방법이 이 함수에는 없다).
export async function collectVerifiedSocialsForRefresh(
  urls: {
    blogUrl?: string | null;
    instagramUrl?: string | null;
    youtubeUrl?: string | null;
  },
  // 직전에 저장돼 있던 스냅샷. 조회에 실패한 항목을 되돌려 놓는 데 쓴다.
  prior: VerifiedSocialMap = {},
): Promise<VerifiedSocialMap> {
  const map: VerifiedSocialMap = {};
  for (const [platform, url] of [
    ['blog', urls.blogUrl],
    ['instagram', urls.instagramUrl],
    ['youtube', urls.youtubeUrl],
  ] as [SocialPlatform, string | null | undefined][]) {
    if (!url) continue;
    const result = await collectSocial(platform, url);
    if (result.status === 'ok') {
      map[platform] = result.verified;
      continue;
    }
    // soft(네트워크 오류)·not_found·not_format 전부 "이번에 확인하지 못했다"로
    // 같이 묶는다. 같은 URL의 이전 스냅샷이 있으면 그대로 두고, 없을 때만
    // 미인증 스냅샷을 만든다.
    const kept = prior[platform];
    map[platform] =
      kept && kept.url === url
        ? kept
        : result.status === 'soft'
          ? result.verified
          : base(platform, url, false);
  }
  return map;
}
