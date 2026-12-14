import type { Block } from '@blocknote/core';
import { ArrowLeft, Pin } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { CampaignBodyView } from '@/components/CampaignBodyView';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { blockNoteToPlainText } from '@/lib/blocknote-text';
import type { Locale } from '@/lib/i18n/config';
import { getPublishedNotice } from '@/lib/queries/notices';
import { pageMetadata, SEO_LOCALE, truncateForDescription } from '@/lib/seo/metadata';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const notice = await getPublishedNotice(id, SEO_LOCALE);
  // Unpublished / missing: the page calls notFound().
  if (!notice) return {};
  // The body is BlockNote block JSON; flatten it to a plain-text lead-in.
  const body = blockNoteToPlainText(notice.body, ' ');
  return pageMetadata({
    title: notice.title,
    description: truncateForDescription(body || `${notice.title} — 캠페인 허브 공지사항입니다.`),
    path: `/support/notices/${id}`,
  });
}

export default async function SupportNoticeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations();
  const notice = await getPublishedNotice(id, (await getLocale()) as Locale);
  if (!notice) notFound();

  const body = Array.isArray(notice.body) ? (notice.body as Block[]) : null;

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <Button asChild variant="ghost" size="sm" className="mb-4">
        <Link href="/support/notices">
          <ArrowLeft className="mr-2 h-4 w-4" />
          {t('support.notice.listBackTo')}
        </Link>
      </Button>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              {notice.pinned && (
                <Badge variant="default" className="mb-2">
                  <Pin className="mr-1 h-3 w-3" />
                  {t('support.notice.pinned')}
                </Badge>
              )}
            </div>
            <span className="text-muted-foreground text-xs">{notice.createdAt.slice(0, 10)}</span>
          </div>
          {/* CardTitle이 렌더하는 h4 대신 h1. CardTitle은
              <h4 data-slot="card-title" className={cn('leading-none', className)}>이므로
              요소 이름만 바뀌고 클래스·data-slot이 같아 시각적으로 동일하다. */}
          <h1 data-slot="card-title" className="text-xl leading-none">
            {notice.title}
          </h1>
        </CardHeader>
        <CardContent>{body && <CampaignBodyView doc={body} />}</CardContent>
      </Card>
    </div>
  );
}
