'use server';

import { canManageCampaign, requireAdminOrBrand } from '@/lib/auth';
import type { ApplicantReviewView } from '@/lib/domain';
import { prisma } from '@/lib/prisma';
import {
  APPLICANT_VIEW_INCLUDE,
  loadBlacklistHistory,
  loadPriorParticipations,
  toReviewViews,
} from '@/lib/queries/applicant-view';

export type ApplicationDetailResult =
  | { ok: true; view: ApplicantReviewView }
  | { ok: false; error: string };

// /admin/applications ships a narrowed row DTO, so the detail dialog fetches the
// full review view when it opens. Keyed on applicationId, which is guessable —
// Prisma connects as a superuser and bypasses RLS, so the permission check here
// is the only thing standing between a guessed id and someone's phone number.
export async function getApplicationReviewDetailAction(
  applicationId: string,
): Promise<ApplicationDetailResult> {
  const profile = await requireAdminOrBrand();

  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    include: {
      ...APPLICANT_VIEW_INCLUDE,
      // 공용 include의 campaign select를 통째로 덮으면 toReviewViews가 필요한 필드가
      // 빠진다 — 권한 확인용 id·brandId만 얹고 나머지는 그대로 펼친다.
      campaign: {
        select: { ...APPLICANT_VIEW_INCLUDE.campaign.select, id: true, brandId: true },
      },
    },
  });
  if (!app) return { ok: false, error: '신청을 찾을 수 없습니다.' };

  if (!canManageCampaign(profile, app.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }

  // requireAdminOrBrand가 런타임에 두 역할로 좁혀 주지만 Profile.role 타입은
  // influencer까지 포함한다 — admin이 아닌 것은 전부 brand로 취급해, 역할이 늘어도
  // 기본이 "덜 보여주는 쪽"으로 떨어지게 한다.
  const viewerRole = profile.role === 'admin' ? 'admin' : 'brand';
  const [history, prior] = await Promise.all([
    loadBlacklistHistory([app.influencerId]),
    // 재참여 표시는 관리자 전용이라 입점사면 읽지도 않는다.
    viewerRole === 'admin' ? loadPriorParticipations([app]) : new Map(),
  ]);
  const [view] = toReviewViews([app], history, prior, viewerRole);
  if (!view) return { ok: false, error: '지원자 정보를 불러올 수 없습니다.' };

  return { ok: true, view };
}
