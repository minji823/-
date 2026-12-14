import { ArrowLeft, CheckCircle2, Clock } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { InquiryAttachmentList } from '@/components/InquiryAttachmentList';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentProfile, redirectToOnboarding } from '@/lib/auth';
import { isInquiryAnswered } from '@/lib/domain';
import { getMyInquiry } from '@/lib/queries/inquiries';

export default async function SupportInquiryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const profile = await getCurrentProfile();
  if (!profile) {
    redirect(`/login?redirect=/support/inquiry/${id}`);
  }
  if (!profile.onboarded) redirectToOnboarding();

  const t = await getTranslations();
  const inquiry = await getMyInquiry(id, profile.id);
  if (!inquiry) notFound();

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <Button asChild variant="ghost" size="sm" className="mb-4">
        <Link href="/support/inquiry">
          <ArrowLeft className="mr-2 h-4 w-4" />
          {t('support.inquiry.listBackTo')}
        </Link>
      </Button>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{t(`enums.inquiryCategory.${inquiry.category}`)}</Badge>
              {isInquiryAnswered(inquiry) ? (
                <Badge variant="default">
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                  {t('support.inquiry.answered')}
                </Badge>
              ) : (
                <Badge variant="secondary">
                  <Clock className="mr-1 h-3 w-3" />
                  {t('support.inquiry.waiting')}
                </Badge>
              )}
            </div>
            <span className="text-muted-foreground text-xs">{inquiry.createdAt.slice(0, 10)}</span>
          </div>
          <CardTitle className="mt-2 text-xl">{inquiry.title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <section>
            <h3 className="mb-2 text-sm font-semibold">{t('support.inquiry.contentHeading')}</h3>
            <p className="text-muted-foreground text-sm whitespace-pre-wrap">{inquiry.body}</p>
          </section>

          {inquiry.attachments.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold">{t('support.inquiry.attachmentLabel')}</h3>
              <InquiryAttachmentList
                inquiryId={inquiry.id}
                attachments={inquiry.attachments}
                openFailedMessage={t('support.inquiry.attachmentOpenFailed')}
              />
            </section>
          )}

          {isInquiryAnswered(inquiry) ? (
            <section className="border-border bg-muted/40 space-y-2 rounded-md border p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t('support.inquiry.replyHeading')}</h3>
                {inquiry.repliedAt && (
                  <span className="text-muted-foreground text-xs">
                    {inquiry.repliedAt.slice(0, 10)}
                  </span>
                )}
              </div>
              {/* 답변 본문이 없는 건은 완료처리로 닫힌 문의다 — 사유별 고정
                  안내문을 답변 자리에 그대로 보여주고, 운영자가 남긴 메모가
                  있으면 그 아래에 붙인다. */}
              <p className="text-sm whitespace-pre-wrap">
                {inquiry.replyBody ??
                  [
                    inquiry.resolution && t(`support.inquiry.resolution.${inquiry.resolution}`),
                    inquiry.resolutionNote,
                  ]
                    .filter(Boolean)
                    .join('\n\n')}
              </p>
            </section>
          ) : (
            <section className="border-border text-muted-foreground rounded-md border border-dashed p-4 text-center text-sm">
              {t('support.inquiry.noReplyYet')}
            </section>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
