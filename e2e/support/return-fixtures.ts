import type { CampaignType, PaidArticleKind, Prisma } from '@prisma/client';

import { prisma } from './db';

const DAY = 24 * 60 * 60 * 1000;

// A seeded campaign of the given kind (prisma/seed.ts). The suite only adds
// applications to it, never edits the campaign itself.
export async function seededCampaignId(
  campaignType: CampaignType,
  paidArticleKind: PaidArticleKind | null = null,
): Promise<string> {
  const campaign = await prisma.campaign.findFirst({
    where: { campaignType, paidArticleKind, deletedAt: null },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!campaign) {
    throw new Error(
      `E2E: 시드 캠페인(${campaignType}/${paidArticleKind})이 없습니다. db:seed 필요.`,
    );
  }
  return campaign.id;
}

// Storage paths are only recorded, not uploaded — the scenarios never open
// these files, and the owner prefix is what the server validates.
function fakeFile(profileId: string, name: string, mimeType = 'image/png') {
  return { path: `${profileId}/e2e-${crypto.randomUUID()}-${name}`, name, size: 1024, mimeType };
}

export interface ReturnFixtureOptions {
  influencerId: string;
  campaignType: CampaignType;
  paidArticleKind?: PaidArticleKind | null;
  urls: string[];
  // Current submission's review status. 'submitted' = 리턴 검수 중.
  reviewStatus?: 'submitted' | 'approved' | 'rejected';
  submittedAt?: Date;
  contentDueAt?: Date;
  editedAt?: Date | null;
}

// An application that already has a return submission — the state the
// edit/review scenarios start from.
export async function createReturnSubmission(opts: ReturnFixtureOptions) {
  const reviewStatus = opts.reviewStatus ?? 'submitted';
  const paidArticleKind = opts.paidArticleKind ?? null;
  const campaignId = await seededCampaignId(opts.campaignType, paidArticleKind);
  const topExposure = paidArticleKind === 'top_exposure';
  const paid = opts.campaignType === 'paid_article';

  const links = opts.urls.map((url) => ({
    url,
    bannerInserted: true,
    captures: topExposure ? [fakeFile(opts.influencerId, 'capture.png')] : [],
  }));
  const documents = paid
    ? (['privacy_consent', 'id_card', 'bank_book'] as const).map((docType) => ({
        ...fakeFile(opts.influencerId, `${docType}.pdf`, 'application/pdf'),
        docType,
      }))
    : [];

  const applicationStatus =
    reviewStatus === 'submitted'
      ? 'under_review'
      : reviewStatus === 'approved'
        ? 'completed'
        : 'awaiting_return';

  return prisma.application.create({
    data: {
      campaignId,
      influencerId: opts.influencerId,
      visitDate: new Date(Date.now() - 7 * DAY),
      status: applicationStatus,
      contentDueAt: opts.contentDueAt ?? new Date(Date.now() + 7 * DAY),
      returnContent: {
        create: {
          links: links as unknown as Prisma.InputJsonValue,
          documents: documents as unknown as Prisma.InputJsonValue,
          media: [],
          status: reviewStatus,
          submittedAt: opts.submittedAt ?? new Date(Date.now() - DAY),
          editedAt: opts.editedAt ?? null,
          ...(reviewStatus === 'submitted' ? {} : { reviewedAt: new Date() }),
          ...(reviewStatus === 'rejected' ? { reviewNote: 'E2E 재제출 사유' } : {}),
        },
      },
    },
    select: { id: true, campaignId: true },
  });
}

export async function readReturnContent(applicationId: string) {
  const [returnContent, application, historyCount] = await Promise.all([
    prisma.returnContent.findUniqueOrThrow({ where: { applicationId } }),
    prisma.application.findUniqueOrThrow({
      where: { id: applicationId },
      select: { status: true },
    }),
    prisma.returnContentHistory.count({ where: { applicationId } }),
  ]);
  return { returnContent, applicationStatus: application.status, historyCount };
}

export function linkUrls(links: Prisma.JsonValue): string[] {
  return (links as { url: string }[]).map((l) => l.url);
}
