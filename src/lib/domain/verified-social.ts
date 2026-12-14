import type { SocialPlatform } from './social';

// URL 기반으로 검증·수집한 소셜 스냅샷. 공개 RSS·메타데이터·위젯에서 모은
// 공개 정보만 담는다. Influencer.verifiedSocials(JSONB)에 플랫폼별로 저장되고,
// 내 정보 화면·지원자 목록이 함께 읽는다. 플랫폼마다 의미 있는 지표만 채워지고
// 나머지는 null이다(저장은 평면 구조 — JSON 직렬화·표시가 단순해서).
export interface VerifiedSocial {
  platform: SocialPlatform;
  url: string;
  // 존재·실재가 확인됐는지. 네트워크 오류 등으로 확인 못 하면 false(URL만 저장).
  verified: boolean;
  verifiedAt: string; // ISO
  // 소유권 인증(코드 삽입)을 마쳤는지. verified(존재)와 별개 — 이름 옆 인증 뱃지는
  // 이 값이 true일 때만 부여한다. 권위 출처는 BlogOwnership 테이블이며, 조회 시
  // 이 스냅샷에 주입된다(블로그 외 플랫폼은 OAuth 미구현이라 항상 false/undefined).
  ownershipVerified?: boolean;
  // 표시용 공통 필드.
  title: string | null; // 블로그명 / 인스타 표시이름 / 채널명
  handle: string | null; // @핸들 (인스타·유튜브)
  imageUrl: string | null; // 프로필/아바타 이미지

  // 인스타그램.
  followers: number | null;
  following: number | null;
  posts: number | null;

  // 유튜브.
  subscribers: number | null;
  subscribersText: string | null; // 축약 원문 (예: "2.66M")
  avgViews: number | null; // 최근 영상 평균 조회수 (RSS 기준)
  videoCount: number | null;

  // 블로그.
  dailyVisitors: number | null; // 오늘 방문자
  // 누적 방문자·이웃 수. 신규·소규모 블로그는 오늘 방문자가 0이라 그것만으로는
  // 규모를 전혀 알 수 없어 함께 받는다(이웃은 인스타의 followers와 뜻이 달라
  // 필드를 따로 둔다 — 한 칸에 담으면 칩 문구를 플랫폼별로 분기해야 한다).
  totalVisitors: number | null;
  neighbors: number | null;
  recentPostCount: number | null;
  latestPostAt: string | null; // RFC822/ISO 원문
}

export type VerifiedSocialMap = Partial<Record<SocialPlatform, VerifiedSocial>>;

// JSON 컬럼(unknown)을 안전하게 VerifiedSocialMap으로 좁힌다. 형태가 어긋나면 빈
// 맵. 플랫폼 키만 추려서 신뢰한다(런타임 방어).
export function asVerifiedSocialMap(value: unknown): VerifiedSocialMap {
  if (!value || typeof value !== 'object') return {};
  const out: VerifiedSocialMap = {};
  for (const platform of ['blog', 'instagram', 'youtube'] as const) {
    const entry = (value as Record<string, unknown>)[platform];
    if (entry && typeof entry === 'object' && 'platform' in entry) {
      out[platform] = entry as VerifiedSocial;
    }
  }
  return out;
}

// "2.66M" / "686M" / "32K" / "8,493" / "6K" / "1.2B" → 숫자(근사). 공개 표기가
// 축약이라 정확값은 아니다. 파싱 실패 시 null.
export function parseAbbrevCount(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const m = raw.replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (Number.isNaN(n)) return null;
  const unit = m[2]?.toUpperCase();
  const mult = unit === 'B' ? 1e9 : unit === 'M' ? 1e6 : unit === 'K' ? 1e3 : 1;
  return Math.round(n * mult);
}

// 큰 수를 한국어 단위로 축약 표시: 12,345,678 → "1,234.6만", 1234 → "1,234".
export function formatCountKo(n: number | null | undefined): string | null {
  if (n == null) return null;
  if (n >= 100_000_000)
    return `${(n / 100_000_000).toLocaleString(undefined, { maximumFractionDigits: 1 })}억`;
  if (n >= 10_000)
    return `${(n / 10_000).toLocaleString(undefined, { maximumFractionDigits: 1 })}만`;
  return n.toLocaleString();
}
