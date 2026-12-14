import { getLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';

import { MyInquiriesView, type InquiryDraft } from '@/components/MyInquiriesView';
import { SupportTabs } from '@/components/SupportTabs';
import { getCurrentProfile, redirectToOnboarding } from '@/lib/auth';
import type { Locale } from '@/lib/i18n/config';
import { getMyInquiries } from '@/lib/queries/inquiries';
import { getMyApplicationOptions } from '@/lib/queries/me';

// 마이페이지에서 "1:1 문의하기"로 넘어올 때 붙는 파라미터. 신청 id만 받는다 —
// 캠페인명·이용일을 URL에 실으면 접근 로그에 개인 일정이 남고, 어차피 문의가
// 지원내역에 연결되므로 운영자는 어드민에서 그 정보를 그대로 본다.
const DRAFT_KINDS = ['schedule', 'cancel', 'edit', 'confirm'] as const;
type DraftKind = (typeof DRAFT_KINDS)[number];

const DRAFT_TITLE: Record<DraftKind, string> = {
  schedule: '이용 일정 변경 문의',
  cancel: '참여 취소 문의',
  edit: '신청 내용 수정 문의',
  confirm: '참여 확정 문의',
};

// 본문은 사용자가 이어서 적을 자리만 남긴다. 취소는 희망 일정을 물을 이유가 없다.
const DRAFT_BODY: Record<DraftKind, string> = {
  schedule: '(변경 사유와 희망 일정을 적어주세요)',
  cancel: '(취소 사유를 적어주세요)',
  edit: '(수정할 내용을 적어주세요)',
  confirm: '(참여 확정 기한이 지난 사정을 적어주세요)',
};

function readKind(raw: string | string[] | undefined): DraftKind | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (DRAFT_KINDS as readonly string[]).includes(value ?? '') ? (value as DraftKind) : null;
}

export default async function SupportInquiryPage({
  searchParams,
}: {
  searchParams: Promise<{ about?: string | string[]; kind?: string | string[] }>;
}) {
  const profile = await getCurrentProfile();
  if (!profile) {
    redirect('/login?redirect=/support/inquiry');
  }
  // 가입 미완료(계정 통합 결정 대기 포함) 계정은 고객센터를 쓸 수 없다 — 문의를
  // 남겨도 그 계정이 곧 통합·수거로 사라져 답변이 갈 곳이 없어진다.
  if (!profile.onboarded) redirectToOnboarding();

  const locale = (await getLocale()) as Locale;
  const [inquiries, applicationOptions] = await Promise.all([
    getMyInquiries(profile.id),
    getMyApplicationOptions(profile.id, locale),
  ]);

  const { about, kind } = await searchParams;
  const applicationId = Array.isArray(about) ? about[0] : about;
  const draftKind = readKind(kind);
  // 본인 신청 목록에 있는 id일 때만 미리 선택한다 — 남의 id를 붙여 와도 선택
  // 항목에 없어 셀렉트가 빈 채로 열리는 일이 없다.
  const linked = applicationOptions.some((option) => option.id === applicationId);

  // kind 없이 about만 오면(지원내역의 `1:1 문의` 버튼) 연결만 걸어두고 제목·본문은
  // 비운다 — 무엇을 물으러 왔는지 모르는데 문구를 채워두면 지우고 쓰게 된다.
  // 분류는 아는 만큼만 찍는다: schedule·cancel·edit로 들어온 건 예약 변경/취소가
  // 확실하고, 그 외에는 지원내역에서 왔다는 것만 아니까 상품/체험 이용에 둔다.
  // confirm(기한이 지난 참여 확정)도 변경·취소가 아니라 상품/체험 이용이다.
  const draft: InquiryDraft | undefined =
    applicationId && linked
      ? {
          category: draftKind && draftKind !== 'confirm' ? 'booking_change' : 'experience_use',
          applicationId,
          title: draftKind ? DRAFT_TITLE[draftKind] : '',
          body: draftKind ? DRAFT_BODY[draftKind] : '',
        }
      : undefined;

  return (
    <>
      <SupportTabs />
      <MyInquiriesView
        inquiries={inquiries}
        draft={draft}
        applicationOptions={applicationOptions}
      />
    </>
  );
}
