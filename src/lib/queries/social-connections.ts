// 마이페이지용 소셜 연결 조회. 토큰 컬럼(access/refresh)은 절대 select하지
// 않는다 — DTO 경계에서 시크릿이 클라이언트로 새지 않게 한다(CLAUDE.md §DTO).

import type { SocialPlatform } from '@/lib/domain/social';
import { prisma } from '@/lib/prisma';
import type { SocialStats } from '@/lib/social/oauth/types';

export interface SocialConnectionView {
  platform: SocialPlatform;
  handle: string | null;
  profileUrl: string | null;
  stats: SocialStats | null;
  statsFetchedAt: string | null;
  verifiedAt: string;
}

export async function getMySocialConnections(profileId: string): Promise<SocialConnectionView[]> {
  const rows = await prisma.socialConnection.findMany({
    where: { influencerId: profileId },
    select: {
      platform: true,
      handle: true,
      profileUrl: true,
      stats: true,
      statsFetchedAt: true,
      verifiedAt: true,
    },
    orderBy: { platform: 'asc' },
  });
  return rows.map((r) => ({
    platform: r.platform,
    handle: r.handle,
    profileUrl: r.profileUrl,
    stats: (r.stats as SocialStats | null) ?? null,
    statsFetchedAt: r.statsFetchedAt?.toISOString() ?? null,
    verifiedAt: r.verifiedAt.toISOString(),
  }));
}
