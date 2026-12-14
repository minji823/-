import { getLocale } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';

import { MyApplicationDetailView } from '@/components/MyApplicationDetailView';
import { requireOnboarded } from '@/lib/auth';
import type { Locale } from '@/lib/i18n/config';
import { getMyApplication } from '@/lib/queries/me';

export default async function MyApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await requireOnboarded();
  if (profile.role === 'admin') redirect('/');
  if (profile.role === 'brand') redirect('/brand');

  const { id } = await params;
  const detail = await getMyApplication(id, profile.id, (await getLocale()) as Locale);
  if (!detail) notFound();

  return (
    <MyApplicationDetailView
      application={detail.application}
      campaign={detail.campaign}
      returnContent={detail.returnContent}
      changeSummary={detail.changeSummary}
      changeHistory={detail.changeHistory}
      notices={detail.notices}
      extraAnswers={detail.extraAnswers}
      rawExtraAnswers={detail.rawExtraAnswers}
      confirmationAnswers={detail.confirmationAnswers}
      rawConfirmationAnswers={detail.rawConfirmationAnswers}
      profilePhone={profile.phone ?? ''}
    />
  );
}
