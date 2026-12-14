import { Check, ExternalLink } from 'lucide-react';

import { PLATFORM_ICON } from '@/components/SocialPlatformIcon';
import { SOCIAL_PLATFORM_LABEL, type SocialPlatform } from '@/lib/domain/social';
import {
  formatCountKo,
  type VerifiedSocial,
  type VerifiedSocialMap,
} from '@/lib/domain/verified-social';

// 플랫폼별 의미 있는 지표를 사람이 읽는 짧은 문자열 배열로. 마이페이지·지원자
// 목록이 공유한다.
export function socialMetricChips(s: VerifiedSocial): string[] {
  const out: string[] = [];
  if (s.platform === 'blog') {
    // 오늘 방문자는 이른 시간대나 소규모 블로그에서 0이 흔하다 — 그것만 보면
    // 규모를 알 수 없어 누적 방문자·이웃을 함께 싣는다. 0도 의미 있는 값이라
    // falsy가 아니라 null로 가른다.
    if (s.dailyVisitors != null) out.push(`오늘 방문 ${formatCountKo(s.dailyVisitors)}`);
    if (s.totalVisitors != null) out.push(`누적 ${formatCountKo(s.totalVisitors)}`);
    if (s.neighbors != null) out.push(`이웃 ${formatCountKo(s.neighbors)}`);
    // 최근 글은 RSS가 비면 0으로 들어오는데 그건 "없음"이 아니라 "알 수 없음"이라
    // 감춘다(naver-blog.ts 분기 2).
    if (s.recentPostCount) out.push(`최근 글 ${s.recentPostCount}개`);
  } else if (s.platform === 'instagram') {
    if (s.followers != null) out.push(`팔로워 ${formatCountKo(s.followers)}`);
    if (s.following != null) out.push(`팔로잉 ${formatCountKo(s.following)}`);
    if (s.posts != null) out.push(`게시물 ${formatCountKo(s.posts)}`);
  } else {
    if (s.subscribers != null)
      out.push(`구독자 ${s.subscribersText ?? formatCountKo(s.subscribers)}`);
    if (s.avgViews != null) out.push(`평균 ${formatCountKo(s.avgViews)}회`);
    if (s.videoCount != null) out.push(`영상 ${formatCountKo(s.videoCount)}개`);
  }
  return out;
}

// 인증된 플랫폼을 이름 옆에 다는 작은 뱃지 (아이콘 + 체크).
export function VerifiedSocialBadge({ platform }: { platform: SocialPlatform }) {
  const Icon = PLATFORM_ICON[platform];
  return (
    <span
      title={`${SOCIAL_PLATFORM_LABEL[platform]} 인증됨`}
      className="bg-muted text-muted-foreground inline-flex items-center gap-[3px] rounded-full px-1.5 py-0.5"
    >
      <Icon className="h-3 w-3" />
      <Check className="h-2.5 w-2.5" strokeWidth={1.5} />
    </span>
  );
}

// 지원자의 소유권 인증 플랫폼 뱃지들 (이름 옆). 단순 메타데이터 존재 확인이
// 아니라 "소유권 인증(ownershipVerified)"을 마친 플랫폼만 뱃지를 단다 — 타인
// 계정 도용 지원을 거르기 위함. 인스타·유튜브는 OAuth 미구현이라 현재는 블로그만.
export function VerifiedSocialBadges({ map }: { map: VerifiedSocialMap }) {
  const verified = (['blog', 'instagram', 'youtube'] as const).filter(
    (p) => map[p]?.ownershipVerified,
  );
  if (verified.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-1">
      {verified.map((p) => (
        <VerifiedSocialBadge key={p} platform={p} />
      ))}
    </span>
  );
}

// 한 플랫폼의 인증 상태 + 지표 + 새 창 링크. 마이페이지 저장 스냅샷 표시와
// 지원자 목록 소셜 칼럼이 공유한다. showLink=false면 열기 버튼을 숨긴다
// (마이페이지는 레이블 옆에 이미 열기 버튼이 있어 중복 방지).
export function VerifiedSocialRow({
  social,
  showLink = true,
  showVerified = true,
  showOwnership = true,
  showEmptyNote = false,
}: {
  social: VerifiedSocial;
  showLink?: boolean;
  showVerified?: boolean;
  // 우측 초록 "인증됨"(소유권) 표시 여부. 지원자 목록은 이름 옆 인증 뱃지가 있어
  // 중복이라 false로 끈다.
  showOwnership?: boolean;
  // 지표가 하나도 없을 때 그 이유를 한 줄 적는다. **기본은 끔** — 저장 전
  // 수치를 못 받은 미리보기·목록에서 켜면 조회 실패로 읽히기 쉬우므로, 본인이
  // "왜 비었지"를 묻게 되는 「내 정보」의 저장된 스냅샷에서만 켠다.
  showEmptyNote?: boolean;
}) {
  const Icon = PLATFORM_ICON[social.platform];
  const chips = socialMetricChips(social);
  // 칩이 하나도 없으면 빈칸만 남아 "고장"과 "가져올 게 없음"이 구분되지 않는다.
  // 인스타그램은 제외한다 — 수집 대상이 아니라 언제나 비어 있으므로, 안내를 달면
  // 모든 사용자에게 영구히 붙는 장식이 될 뿐 알려주는 게 없다.
  const emptyNote =
    showEmptyNote && social.platform !== 'instagram'
      ? '아직 불러올 수 있는 정보가 없습니다.'
      : null;
  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-1.5 text-sm">
        {/* 플랫폼명 옆에 계정/블로그/채널 타이틀을 함께 표시. */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Icon className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
          <span className="shrink-0 font-medium">{SOCIAL_PLATFORM_LABEL[social.platform]}</span>
          {social.title && (
            <span className="text-muted-foreground truncate" title={social.title}>
              {social.title}
            </span>
          )}
          {showLink && (
            <a
              href={social.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground hover:text-primary"
              title="새 창에서 열기"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
        {(showVerified || (showOwnership && social.ownershipVerified)) && (
          <div className="flex shrink-0 items-center gap-1.5">
            {/* 소유권 인증되면 초록 "인증됨"이 우선. 그 외엔 showVerified일 때만
                메타데이터 존재 여부(인증됨/미인증)를 흐리게 표시. */}
            {showOwnership && social.ownershipVerified ? (
              <span className="text-success inline-flex items-center gap-0.5 text-xs font-medium">
                <Check className="h-3 w-3" />
                인증됨
              </span>
            ) : (
              showVerified &&
              (social.verified ? (
                <span className="text-muted-foreground inline-flex items-center gap-0.5 text-xs">
                  <Check className="h-3 w-3" />
                  인증됨
                </span>
              ) : (
                <span className="text-muted-foreground text-xs">미인증</span>
              ))
            )}
          </div>
        )}
      </div>
      {chips.length > 0 ? (
        <div className="text-muted-foreground pl-5 text-xs break-words">{chips.join(' · ')}</div>
      ) : (
        emptyNote && <div className="text-muted-foreground pl-5 text-xs">{emptyNote}</div>
      )}
    </div>
  );
}
