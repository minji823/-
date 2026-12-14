import type { Block } from '@blocknote/core';
import { getLocale, getTranslations } from 'next-intl/server';

import { CampaignBodyView } from '@/components/CampaignBodyView';
import { SupportTabs } from '@/components/SupportTabs';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import type { Locale } from '@/lib/i18n/config';
import { getPublishedFaqs } from '@/lib/queries/faqs';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata = pageMetadata({
  title: '자주하는 질문',
  description:
    '체험단·기자단 신청, 선정, 리턴 콘텐츠 제출에 대해 자주 묻는 질문과 답변을 모았습니다.',
  path: '/support/faq',
});

export default async function SupportFaqPage() {
  const t = await getTranslations();
  const faqs = await getPublishedFaqs((await getLocale()) as Locale);

  return (
    <>
      <SupportTabs />
      <div className="container mx-auto max-w-4xl px-4 pt-6 pb-8">
        <div className="mb-6">
          <h1 className="mb-2 text-xl">{t('support.faq.title')}</h1>
          <p className="text-muted-foreground text-sm">{t('support.faq.description')}</p>
        </div>

        {faqs.length === 0 ? (
          <div className="border-border text-muted-foreground rounded-md border border-dashed py-16 text-center text-sm">
            {t('support.faq.empty')}
          </div>
        ) : (
          <Accordion
            type="multiple"
            className="border-border divide-border divide-y rounded-md border"
          >
            {faqs.map((faq) => (
              <AccordionItem key={faq.id} value={faq.id} className="px-4">
                <AccordionTrigger className="text-left">{faq.question}</AccordionTrigger>
                <AccordionContent>
                  {Array.isArray(faq.answer) && <CampaignBodyView doc={faq.answer as Block[]} />}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </div>
    </>
  );
}
