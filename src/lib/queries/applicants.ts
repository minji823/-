import { type ApplicantReviewView, type Campaign } from '@/lib/domain';
import { DEFAULT_LOCALE } from '@/lib/i18n/config';
import { prisma } from '@/lib/prisma';

import {
  APPLICANT_VIEW_INCLUDE,
  loadBlacklistHistory,
  loadPriorParticipations,
  toReviewViews,
} from './applicant-view';
import {
  buildApplicationOrderBy,
  DEFAULT_APPLICATION_SORT,
  type ApplicationSort,
} from './application-sort';
import { toDomainCampaign } from './campaigns';

export interface CampaignWithApplicants {
  campaign: Campaign;
  views: ApplicantReviewView[];
  // True when the campaign is soft-deleted — drives the read-only archive mode
  // on the applicants page.
  deleted: boolean;
}

// Returns the campaign and every application against it, joined with the
// applying profile, that profile's Influencer extension (stats + manner
// score), any return content, and the applicants' blacklist history.
// viewerRole은 그대로 toReviewViews로 내려가 admin 전용 필드를 떨어뜨린다 —
// 입점사 지원자 화면이 살아날 때 'brand'만 넘기면 노출이 자동으로 닫힌다.
export async function getCampaignWithApplicants(
  campaignId: string,
  viewerRole: 'admin' | 'brand',
  sort: ApplicationSort = DEFAULT_APPLICATION_SORT,
): Promise<CampaignWithApplicants | null> {
  // No deletedAt filter: this query backs the admin-only applicants page, and
  // admins must still reach the applicant list of soft-deleted campaigns.
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
  });
  if (!campaign) return null;

  const applications = await prisma.application.findMany({
    where: { campaignId },
    orderBy: buildApplicationOrderBy(sort),
    include: APPLICANT_VIEW_INCLUDE,
  });

  const [history, prior] = await Promise.all([
    loadBlacklistHistory(applications.map((a) => a.influencerId)),
    // 재참여 표시는 관리자 전용이라 입점사면 읽지도 않는다.
    viewerRole === 'admin' ? loadPriorParticipations(applications) : new Map(),
  ]);

  return {
    // Admin/brand management view (ko-only surface).
    campaign: toDomainCampaign(campaign, DEFAULT_LOCALE),
    views: toReviewViews(applications, history, prior, viewerRole),
    deleted: campaign.deletedAt !== null,
  };
}
