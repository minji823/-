import { Pin } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import Link from 'next/link';

import { SupportTabs } from '@/components/SupportTabs';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { Locale } from '@/lib/i18n/config';
import { getPublishedNotices } from '@/lib/queries/notices';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: '공지사항',
  description: '캠페인 허브 서비스 운영 관련 안내사항과 업데이트 소식입니다.',
  path: '/support/notices',
});

export default async function SupportNoticesPage() {
  const t = await getTranslations();
  const notices = await getPublishedNotices((await getLocale()) as Locale);

  return (
    <>
      <SupportTabs />
      <div className="container mx-auto max-w-4xl px-4 pt-6 pb-8">
        <div className="mb-6">
          <h1 className="mb-2 text-xl">{t('support.notice.title')}</h1>
          <p className="text-muted-foreground text-sm">{t('support.notice.description')}</p>
        </div>

        {notices.length === 0 ? (
          <div className="border-border text-muted-foreground rounded-md border border-dashed py-16 text-center text-sm">
            {t('support.notice.empty')}
          </div>
        ) : (
          <div className="space-y-3">
            {notices.map((notice) => (
              <Link key={notice.id} href={`/support/notices/${notice.id}`} className="block">
                <Card className="hover:border-primary relative transition-colors">
                  <CardHeader>
                    {notice.pinned && (
                      <Badge variant="default">
                        <Pin className="mr-1 h-3 w-3" />
                        {t('support.notice.pinned')}
                      </Badge>
                    )}
                    <span className="text-muted-foreground absolute top-6 right-6 shrink-0 text-xs">
                      {notice.createdAt.slice(0, 10)}
                    </span>
                    <CardTitle className="mt-1 text-base">{notice.title}</CardTitle>
                    <CardDescription className="mb-6 line-clamp-1">
                      {extractFirstParagraph(notice.body)}
                    </CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

// Pulls the first paragraph-like text out of a BlockNote document so the list
// can show a one-line preview without rendering the full editor view.
function extractFirstParagraph(body: unknown): string {
  if (!Array.isArray(body)) return '';
  for (const block of body) {
    if (!block || typeof block !== 'object') continue;
    const content = (block as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    const text = content
      .map((node) => (node && typeof node === 'object' ? (node as { text?: string }).text : ''))
      .filter(Boolean)
      .join('');
    if (text) return text;
  }
  return '';
}
