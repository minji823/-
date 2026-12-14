import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { AdminInquiryDetailView } from '@/components/AdminInquiryDetailView';
import { requireAdmin } from '@/lib/auth';
import { INQUIRY_RESOLUTIONS, type InquiryResolution } from '@/lib/domain';
import { getAdminInquiry, listInquiryReplyTemplates } from '@/lib/queries/admin-inquiries';

export default async function AdminInquiryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const [inquiry, replyTemplates] = await Promise.all([
    getAdminInquiry(id),
    listInquiryReplyTemplates(),
  ]);
  if (!inquiry) notFound();

  // 완료처리 시 사용자에게 실제로 뜨는 안내 문구. 어드민 화면은 한국어 전용이라
  // i18n을 타지 않지만, 이 문구만은 사용자 화면과 **같은 출처**여야 한다 —
  // 어드민용으로 따로 적어 두면 CSV를 고칠 때 한쪽만 바뀌어, 운영자가 보는
  // 미리보기와 사용자가 받는 문구가 갈린다. 그래서 서버에서 번역해 내려보낸다.
  const t = await getTranslations();
  const resolutionNotices = Object.fromEntries(
    INQUIRY_RESOLUTIONS.map((resolution) => [
      resolution,
      t(`support.inquiry.resolution.${resolution}`),
    ]),
  ) as Record<InquiryResolution, string>;

  return (
    <AdminInquiryDetailView
      inquiry={inquiry}
      resolutionNotices={resolutionNotices}
      replyTemplates={replyTemplates}
    />
  );
}
