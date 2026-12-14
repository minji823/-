import type { Notice as DbNotice } from '@prisma/client';

import type { Notice } from '@/lib/domain';
import { DEFAULT_LOCALE, type Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';
import { prisma } from '@/lib/prisma';

// Resolves per-locale columns to the active locale (vi→en→ko). Display use only;
// admin edit needs the raw per-locale columns (see toNoticeEdit in Phase C).
function toDomainNotice(row: DbNotice, locale: Locale): Notice {
  return {
    id: row.id,
    title: pickLocale(locale, { ko: row.titleKo, en: row.titleEn, vi: row.titleVi }),
    body: pickLocale(locale, { ko: row.bodyKo, en: row.bodyEn, vi: row.bodyVi }),
    pinned: row.pinned,
    isPublished: row.isPublished,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Public — published only. Pinned posts surface first, then newest.
export async function getPublishedNotices(locale: Locale): Promise<Notice[]> {
  const rows = await prisma.notice.findMany({
    where: { isPublished: true },
    orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
  });
  return rows.map((r) => toDomainNotice(r, locale));
}

export async function getPublishedNotice(id: string, locale: Locale): Promise<Notice | null> {
  const row = await prisma.notice.findFirst({
    where: { id, isPublished: true },
  });
  return row ? toDomainNotice(row, locale) : null;
}

// Ids + last-modified stamps of published notices, for sitemap.xml. Locale
// independent and intentionally minimal — see getCampaignSitemapEntries.
export async function getNoticeSitemapEntries(): Promise<{ id: string; updatedAt: Date }[]> {
  return prisma.notice.findMany({
    where: { isPublished: true },
    select: { id: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  });
}

// Admin — all notices including drafts. Displayed in the admin (ko-only) UI.
export async function getAdminNotices(): Promise<Notice[]> {
  const rows = await prisma.notice.findMany({
    orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
  });
  return rows.map((r) => toDomainNotice(r, DEFAULT_LOCALE));
}

// Raw per-locale shape for the admin edit form (all three languages, unresolved).
export interface NoticeEdit {
  id: string;
  titleKo: string;
  titleEn: string;
  titleVi: string;
  bodyKo: unknown;
  bodyEn: unknown;
  bodyVi: unknown;
  pinned: boolean;
  isPublished: boolean;
}

export async function getAdminNotice(id: string): Promise<NoticeEdit | null> {
  const row = await prisma.notice.findUnique({ where: { id } });
  if (!row) return null;
  return {
    id: row.id,
    titleKo: row.titleKo,
    titleEn: row.titleEn ?? '',
    titleVi: row.titleVi ?? '',
    bodyKo: row.bodyKo,
    bodyEn: row.bodyEn ?? undefined,
    bodyVi: row.bodyVi ?? undefined,
    pinned: row.pinned,
    isPublished: row.isPublished,
  };
}
