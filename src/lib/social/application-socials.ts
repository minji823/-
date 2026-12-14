// 신청 폼의 소셜 채널 구성 (순수 함수, 외부 호출 없음). 신청 폼(표시)과
// applyToCampaignAction(검증)이 같은 판정을 쓰도록 한 곳에 둔다.
//
// 회원 프로필(「내 정보」)이 소셜 채널의 정본이다. 채널마다 따로 판단한다:
//   - 등록된 채널    → 읽기 전용으로 보여준다(필수 여부 무관). 수정은 내 정보에서만.
//   - 미등록 필수 채널 → 입력을 받아 검증한 뒤 프로필에 채운다.
//   - 미등록 선택 채널 → 보여주지 않는다(입력칸 없음).
// 신청 건에는 소셜 정보를 남기지 않는다 — 지원자 화면은 프로필의 현재 값을 읽는다.

import { SOCIAL_PLATFORM_LABEL, SOCIAL_PLATFORMS, type SocialPlatform } from '@/lib/domain/social';

import { socialUrlFormatError } from './url';

export type ApplicationSocialSlot =
  | {
      platform: SocialPlatform;
      kind: 'registered';
      url: string;
      required: boolean;
      // 등록 URL이 지금 형식 규칙에 맞지 않으면 그 사유. 실재 여부는 보지 않는다 —
      // 저장할 때 확인했고, 이후 사라진 계정은 크론(refresh-socials)이 정리한다.
      formatError: string | null;
    }
  | { platform: SocialPlatform; kind: 'input' };

export type RegisteredSocialUrls = Partial<Record<SocialPlatform, string | null>>;

export function applicationSocialSlots(
  requiredSocials: readonly SocialPlatform[],
  registered: RegisteredSocialUrls,
): ApplicationSocialSlot[] {
  return SOCIAL_PLATFORMS.flatMap((platform): ApplicationSocialSlot[] => {
    const url = registered[platform]?.trim();
    const required = requiredSocials.includes(platform);
    if (url) {
      return [
        {
          platform,
          kind: 'registered',
          url,
          required,
          formatError: socialUrlFormatError(platform, url),
        },
      ];
    }
    return required ? [{ platform, kind: 'input' }] : [];
  });
}

// 신청을 막는 등록 채널 — 필수인데 등록 URL이 형식 규칙에 맞지 않는 것. 선택 채널은
// 신청에 쓰이지 않으니 틀려 있어도 막지 않는다.
export function blockingRegisteredSlots(
  slots: ApplicationSocialSlot[],
): Extract<ApplicationSocialSlot, { kind: 'registered' }>[] {
  return slots.filter(
    (s): s is Extract<ApplicationSocialSlot, { kind: 'registered' }> =>
      s.kind === 'registered' && s.required && s.formatError !== null,
  );
}

export function reregisterSocialMessage(platform: SocialPlatform): string {
  return `등록된 ${SOCIAL_PLATFORM_LABEL[platform]} URL을 내 정보에서 다시 등록해야 신청할 수 있습니다.`;
}

// 신청 폼에서 내 정보로 갔다가 돌아오는 경로. 캠페인 상세가 ?apply=1을 보면 신청
// 모달을 다시 연다. 내 정보는 returnTo가 있으면 "신청으로 돌아가기"를 띄운다.
export const APPLY_RESUME_PARAM = 'apply';

export function profileEditHrefForApply(campaignId: string): string {
  const back = `/campaigns/${campaignId}?${APPLY_RESUME_PARAM}=1`;
  return `/me/profile?returnTo=${encodeURIComponent(back)}`;
}
