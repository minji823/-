import type { ApplicantContext } from '@/components/CampaignBrowser';
import { getCurrentProfile } from '@/lib/auth';
import { reapplyMode } from '@/lib/domain';
import { asVerifiedSocialMap } from '@/lib/domain/verified-social';
import { prisma } from '@/lib/prisma';

import { withBlogOwnership } from './applicant-view';

// Resolves the current viewer into the shape CampaignBrowser expects: their
// role plus prefill data for the application form. Returns null for guests.
// Shared by the main listing and the per-campaignType listing pages.
export async function getApplicantContext(): Promise<ApplicantContext | null> {
  const profile = await getCurrentProfile();
  if (!profile) return null;

  const influencer =
    profile.role === 'influencer'
      ? await prisma.influencer.findUnique({
          where: { id: profile.id },
          include: { blogOwnership: true },
        })
      : null;

  return {
    role: profile.role,
    // 가입 미완료(계정 통합 결정 대기 포함)면 신청 CTA를 온보딩 안내로 바꾼다.
    // 서버 액션도 requireOnboarded로 막지만, 눌러본 뒤에야 알게 하지 않는다.
    onboarded: profile.onboarded,
    appliedCampaignIds: await getBlockedCampaignIds(
      profile.role === 'influencer' ? profile.id : null,
    ),
    prefill: {
      name: profile.name,
      email: profile.email,
      phone: profile.phone ?? undefined,
      blogUrl: influencer?.blogUrl ?? undefined,
      instagramUrl: influencer?.instagramUrl ?? undefined,
      youtubeUrl: influencer?.youtubeUrl ?? undefined,
      // 등록 채널을 신청 폼에 읽기 전용으로 그릴 스냅샷. 블로그 소유권 인증이 현재
      // URL과 맞으면 ownershipVerified가 켜진다(지원자 화면과 같은 주입).
      socials: withBlogOwnership(
        asVerifiedSocialMap(influencer?.verifiedSocials),
        influencer?.blogOwnership ?? null,
        influencer?.blogUrl ?? null,
      ),
    },
  };
}

// 재신청이 막혀 있는 캠페인 id 목록 — 목록 카드·상세 사이드바가 신청 버튼을
// 「지원 완료」로 바꿔 폼 자체를 열지 않게 하는 근거다. 예전엔 이 판정이 제출 이후에만
// 있어서, 폼을 다 채우고 나서야 "이미 이 캠페인에 지원하셨습니다"를 보게 됐다.
//
// **판정 규칙은 applyToCampaignAction과 같은 reapplyMode 하나를 쓴다** — 캠페인별
// 가장 최근 지원건이 리턴 승인까지 끝났거나(재참여), 검토 대기 단계에서 본인이
// 취소한 건이면 다시 신청할 수 있으므로 여기서 빠진다. 규칙을 복사해 두면 화면은
// 막는데 서버는 받거나(그 반대) 하는 어긋남이 생긴다.
async function getBlockedCampaignIds(influencerId: string | null): Promise<string[]> {
  if (!influencerId) return [];
  // 같은 캠페인에 행이 여럿일 수 있다(재참여). 최신순으로 읽어 캠페인마다 첫 행만 본다.
  const applications = await prisma.application.findMany({
    where: { influencerId },
    orderBy: { appliedAt: 'desc' },
    select: {
      campaignId: true,
      status: true,
      changes: { orderBy: { createdAt: 'desc' }, take: 1, select: { type: true } },
    },
  });
  const seen = new Set<string>();
  const blocked: string[] = [];
  for (const a of applications) {
    if (seen.has(a.campaignId)) continue;
    seen.add(a.campaignId);
    const mode = reapplyMode({ status: a.status, latestChangeType: a.changes[0]?.type });
    if (mode === 'blocked') blocked.push(a.campaignId);
  }
  return blocked;
}
