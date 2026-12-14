'use client';

import {
  ArrowLeft,
  CheckCircle,
  Clock,
  ExternalLink,
  History,
  Megaphone,
  Plus,
} from 'lucide-react';
import { useLocale } from 'next-intl';
import Link from 'next/link';
import { useCallback, useState, useTransition, type ReactNode } from 'react';
import { toast } from 'sonner';

import {
  ApplicationChangeDialogs,
  SelfServiceButtons,
  type ChangeDialogState,
} from '@/components/ApplicationChangeDialogs';
import { ApplicationHistoryDialog } from '@/components/ApplicationHistoryDialog';
import {
  ApplicationProgressBadge,
  ApplicationProgressNotice,
} from '@/components/ApplicationProgressNotice';
import {
  ApplicationStatusBadge,
  ConfirmationResubmitBadge,
  ReturnOverdueBadge,
} from '@/components/ApplicationStatusBadge';
import { AttachmentLinkList } from '@/components/AttachmentLinkList';
import { ContentAssetDownload, ContentAssetPending } from '@/components/ContentAssetDownload';
import { DisclosureBannerCopy } from '@/components/DisclosureBannerCopy';
import { PrivacyConsentDownload } from '@/components/PrivacyConsentDownload';
import { ReturnDocumentField } from '@/components/ReturnDocumentField';
import { keywordCheckNeedsConfirm, type KeywordCheckState } from '@/components/ReturnKeywordStatus';
import { ReturnLinkCard, type ReturnLinkDraft } from '@/components/ReturnLinkCard';
import { ReturnMediaImageField, ReturnMediaVideoField } from '@/components/ReturnMediaFields';
import { ReturnAttemptList } from '@/components/ReturnSubmissionHistory';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { createApplicationAttachmentUrlAction } from '@/lib/actions/application-attachments';
import { editReturnContentAction, submitReturnContentAction } from '@/lib/actions/return-content';
import {
  allReturnAttempts,
  applicationFieldConfig,
  applicationStatusLabel,
  bucketForApplicationStatus,
  CAMPAIGN_TYPE_LABEL,
  CITY_LABEL,
  closedReason,
  confirmationHistory,
  confirmDeadlineNotice,
  formatKstDateTime,
  formatKstDueDate,
  hasUsageInfo,
  isConfirmationChange,
  isPaidArticle,
  isVideoMedia,
  missingRequiredExtraAnswers,
  paysManuscriptFee,
  requiredReturnDocuments,
  RETURN_CAPTURE_MAX_COUNT,
  RETURN_CONTENT_WINDOW_DAYS,
  RETURN_LINK_MAX_COUNT,
  RETURN_REMINDER_DAYS,
  returnCapturesRequired,
  returnDaysLeft,
  returnMediaAllowed,
  SELECTION_RESULT_NOTICE,
  showsConfirmationAnswers,
  showsUsageInfo,
  THEME_LABEL,
  type Application,
  type ApplicationChangeSummary,
  type ApplicationStatus,
  type Campaign,
  type CampaignType,
  type ConfirmationReviewStatus,
  type ExtraApplicationAnswer,
  type ExtraApplicationAnswerView,
  type PublicApplicationChangeEntry,
  type PublicApplicationNoticeEntry,
  type ReturnContent,
  type ReturnDocument,
  type ReturnDocumentType,
  type ReturnLink,
  type ReturnMedia,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';

export function MyApplicationDetailView({
  application,
  campaign,
  returnContent,
  changeSummary,
  changeHistory,
  notices,
  extraAnswers,
  rawExtraAnswers,
  confirmationAnswers,
  rawConfirmationAnswers,
  profilePhone,
}: {
  application: Application;
  campaign: Campaign;
  returnContent?: ReturnContent;
  // 변경 이력 요약 — 취소 사유 문구와 일정 변경 진행 상황을 목록과 똑같이 쓴다.
  changeSummary: ApplicationChangeSummary;
  // 변경 이력(최신순). 본인이 볼 값만 담긴다.
  changeHistory: PublicApplicationChangeEntry[];
  // 운영팀이 보낸 특이사항 안내(최신순). 회수된 건은 담기지 않는다.
  notices: PublicApplicationNoticeEntry[];
  // 캠페인이 정의한 추가 질문의 답변(활성 로케일 해석 완료, 미응답 포함).
  extraAnswers: ExtraApplicationAnswerView[];
  // 수정 창이 초안을 복원하는 데 쓰는 원본 답변.
  rawExtraAnswers: ExtraApplicationAnswer[];
  // 확정 시점에 받은 정보(표시용 / 수정 창 복원용).
  confirmationAnswers: ExtraApplicationAnswerView[];
  rawConfirmationAnswers: ExtraApplicationAnswer[];
  // 수정 창의 연락처 초기값 (Profile이 연락처의 SSOT).
  profilePhone: string;
}) {
  const [dialog, setDialog] = useState<ChangeDialogState | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  // 추가 질문 라벨·선택지 해석 기준 — 신청 폼과 같은 활성 로케일.
  const locale = useLocale() as Locale;
  // 타입별 라벨·인원 수집 여부 — 신청 폼과 같은 근거를 쓴다.
  const fields = applicationFieldConfig(campaign.campaignType);
  // 원고료 지급 여부 — 기자단, 그리고 「원고료 지급」을 고른 체험단·PRO. 정산 서류·
  // 스폰서 배너 문구·제출 완료/지급 완료 안내가 여기에 걸린다.
  const paysFee = paysManuscriptFee(campaign.campaignType, campaign.paidArticleFee);
  // 이 캠페인이 리턴 제출 시 요구하는 서류. 원고료를 지급하지 않는 체험단·이벤트·PRO는
  // 빈 배열이라 서류 섹션이 통째로 사라진다.
  const requiredDocs = requiredReturnDocuments(paysFee);
  // 상단 노출형 기자단만 링크마다 노출 증빙 캡쳐 칸을 그린다.
  const showCaptures = returnCapturesRequired(campaign.campaignType, campaign.paidArticleKind);
  // 체험 사진·영상 칸은 **체험단 계열만**(선택 항목). 기자단에 열지 않는 이유는
  // 필요 없어서가 아니라 이미 있어서다 — 그쪽이 요구하는 상단 노출 이미지는 위
  // showCaptures가 링크마다 받는다. 둘을 다 열면 한 화면에 사진 칸이 둘이 된다.
  const showMedia = returnMediaAllowed(campaign.campaignType);
  // 관리자 대행 확정은 필수 검사를 건너뛰므로 본인도 모르는 사이 빈 항목이 생긴다.
  const missingConfirmation = missingRequiredExtraAnswers(
    campaign.extraConfirmationFields,
    rawConfirmationAnswers,
  );
  const contentAssets = application.contentAssetUrls ?? [];
  // 관리자·업체가 전달한 이용권·바우처. 경로만 담겨 있어 누를 때 서명 URL을 받는다.
  const usageFiles = application.usageFiles ?? [];
  const dueDate = application.contentDueAt ? formatKstDueDate(application.contentDueAt) : null;
  // 마감까지 남은 일수. 음수면 그만큼 지났다 — **지났다고 제출 폼을 닫지 않는다**
  // (2026-08-24 결정). 경과 여부는 안내 문구의 강도만 바꾼다.
  const daysLeft = application.contentDueAt
    ? returnDaysLeft(application.contentDueAt, new Date())
    : null;
  // 목록으로 돌아갈 때 이 신청이 속한 탭을 열어준다 — 브라우저 뒤로가기(URL의
  // ?tab= 복원)와 결과가 같아지도록. 기본 탭이면 파라미터를 붙이지 않는다.
  const bucket = bucketForApplicationStatus(application.status);
  const backHref = bucket === 'applied' ? '/me' : `/me?tab=${bucket}`;

  // 제출 회차를 '지금 낸 것'과 '지나간 것'으로 가른다. allReturnAttempts는 현재
  // 제출을 맨 앞에 두고 그 뒤에 지난 회차를 붙인다.
  const [currentAttempt, ...pastAttempts] = allReturnAttempts(returnContent);
  // 제출 내용 수정은 검수 대기(리턴 검수 중) 동안만 연다(2026-11-20 운영 요청). 승인되거나
  // 재제출 요청을 받으면 버튼이 사라진다 — 재제출은 위의 제출 폼이 맡는다. 서버
  // (editReturnContentAction)도 같은 조건으로 다시 막는다.
  const canEditReturn =
    application.status === 'under_review' && returnContent?.status === 'submitted';
  const [editingReturn, setEditingReturn] = useState(false);
  // 이력 창에 담길 건수 — 0이면 버튼 자체를 띄우지 않는다.
  //
  // 확정 정보 줄은 빼고 센다(isConfirmationChange). 창 안에서 그 줄들은 「변경 이력」이
  // 아니라 「확정 정보 제출 기록」이 값 단위로 그리므로, 양쪽을 다 세면 한 기록이 두 번
  // 계산돼 버튼 숫자가 실제 표시 건수보다 부풀어 오른다.
  const historyCount =
    changeHistory.filter((e) => !isConfirmationChange(e.type)).length +
    confirmationHistory(changeHistory, campaign.extraConfirmationFields, (v) =>
      pickLocale(locale, v),
    ).length +
    pastAttempts.length;

  return (
    <div className="container mx-auto flex max-w-3xl flex-col gap-4 px-4 py-8">
      <Button asChild variant="ghost" size="sm" className="self-start">
        <Link href={backHref}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          나의 캠페인 목록으로
        </Link>
      </Button>

      <Card>
        {/* CardHeader 기본값은 grid + gap-1.5 라 줄마다 간격이 같다. 여기는
            "뱃지줄 / 제목+업체명" 두 덩어리라 flex + gap-2 로 바꾸고, 한 덩어리
            안은 gap-1 로 묶는다 — 개별 요소에 mt-*를 붙이지 않기 위해서다. */}
        <CardHeader className="flex flex-col gap-2">
          <div className="flex w-full items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{CAMPAIGN_TYPE_LABEL[campaign.campaignType]}</Badge>
              <Badge variant="outline">{CITY_LABEL[campaign.city]}</Badge>
              <Badge variant="outline">{THEME_LABEL[campaign.theme]}</Badge>
              <ApplicationStatusBadge
                status={application.status}
                campaignType={campaign.campaignType}
                paysFee={paysFee}
              />
              {/* 상태는 계속 `리턴 대기`이므로 늦은 건임을 뱃지로 갈라 보여준다. */}
              <ReturnOverdueBadge
                status={application.status}
                contentDueAt={application.contentDueAt}
              />
              {/* 같은 이유 — 재제출 요청을 받아도 상태는 `확정정보 검토중`에 머문다. */}
              <ConfirmationResubmitBadge
                status={application.status}
                confirmationReviewStatus={application.confirmationReviewStatus}
              />
              <ApplicationProgressBadge
                summary={changeSummary}
                status={application.status}
                campaignType={campaign.campaignType}
              />
              <span className="text-muted-foreground text-xs">
                {application.appliedAt.slice(0, 10)} 신청
              </span>
            </div>
            {/* 우측 상단 — 이력 진입점. 이력은 지금 할 일이 아니라 '필요할 때
                열어보는 것'이라 dimmed(ghost)로 눌러 두고, 본문 흐름 밖인 헤더
                모서리에 둔다. 기록이 하나도 없으면 버튼 자체를 띄우지 않는다.
                shrink-0: 왼쪽 뱃지 줄이 길어져도 버튼이 찌그러지지 않게 한다. */}
            {historyCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground h-7 shrink-0 px-2 text-xs"
                onClick={() => setHistoryOpen(true)}
              >
                <History className="mr-0 size-3" />
                변경/제출 이력보기 ({historyCount})
              </Button>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <CardTitle className="text-xl">
              <Link href={`/campaigns/${campaign.id}`} className="hover:underline">
                {campaign.title}
              </Link>
            </CardTitle>
            <p className="text-muted-foreground text-sm">{campaign.businessName}</p>
          </div>
        </CardHeader>
        {/* 카드 안의 세로 리듬은 이 한 줄이 정한다 — 구분선(divide-y)과 위아래
            여백을 부모가 주고, 각 섹션은 자기 바깥 여백(border-t·pt-*·mb-*)을
            갖지 않는다. 섹션을 추가·삭제·재배치해도 간격을 손볼 일이 없다.
            직접 자식만 한 칸이 되므로 **덩어리를 프래그먼트로 묶지 않는다** —
            묶으면 그 안이 구분선 없이 뭉치고, 풀면 관심사가 다른 것들이 같은 굵기로
            나열된다. 한 칸 = 관심사 하나(Group)로 맞춘다. */}
        <CardContent className="flex flex-col divide-y [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
          {/* 지금 어떤 상태이고 무엇을 해야 하는지 — 항상 맨 위. 안내 문구가
              "아래 [참여 확정] 버튼을"처럼 버튼을 가리키므로 처리 버튼도 같은
              덩어리에 둔다. */}
          <Group title="진행 안내">
            <StatusGuide
              status={application.status}
              campaignType={campaign.campaignType}
              paysFee={paysFee}
              returnContent={returnContent}
              confirmationReviewStatus={application.confirmationReviewStatus}
              confirmationReviewNote={application.confirmationReviewNote}
              dueDate={dueDate}
              daysLeft={daysLeft}
              changeSummary={changeSummary}
              visitDate={application.visitDate}
            />
            <ApplicationProgressNotice
              summary={changeSummary}
              status={application.status}
              campaignType={campaign.campaignType}
            />
            <SelfServiceButtons
              application={application}
              campaignTitle={campaign.title}
              campaignType={campaign.campaignType}
              collectsApplicantTime={campaign.collectsApplicantTime}
              theme={campaign.theme}
              visitWindow={campaign.visitWindow}
              baseHeadcount={campaign.baseHeadcount ?? null}
              storeUrl={campaign.storeUrl}
              fields={fields}
              changeSummary={changeSummary}
              extraApplicationFields={campaign.extraApplicationFields}
              extraConfirmationFields={campaign.extraConfirmationFields}
              confirmationAnswers={rawConfirmationAnswers}
              extraAnswers={rawExtraAnswers}
              locale={locale}
              phone={profilePhone}
              onOpen={setDialog}
              className="flex flex-wrap items-center gap-2"
            />
          </Group>

          {/* 운영팀이 사람 손으로 보낸 안내. 「진행 안내」가 시스템이 정한 다음 할 일이라면
              이쪽은 이 건에만 생긴 특이사항이라, 바로 아래에 붙여 열자마자 눈에 들어오게
              한다. 없으면 그리지 않는다 — 빈 자리는 「누락」으로 읽힌다(이용 정보와 같은 방침). */}
          {notices.length > 0 && (
            <Group title="운영팀 안내">
              {/* 여러 건이 쌓이므로 각 건을 카드로 감싸지 않고 구분선으로만 나눈다 —
                  카드 안의 카드가 되면 이 Group이 다른 덩어리보다 무거워 보인다. */}
              <ul className="divide-y">
                {notices.map((n) => (
                  <li key={n.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
                    <p className="text-sm font-medium">{n.title}</p>
                    <p className="text-sm whitespace-pre-wrap">{n.body}</p>
                    <p className="text-muted-foreground text-xs">{formatKstDateTime(n.at)}</p>
                  </li>
                ))}
              </ul>
            </Group>
          )}

          {/* 내가 낸 값들 — 신청 때 낸 것과 확정 때 낸 것을 한 덩어리로 묶는다.
              둘 다 "무엇을 제출했는지"라 따로 떼어 놓으면 같은 것을 두 번 찾게 된다. */}
          <Group title="신청 정보">
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <DetailRow label={fields.visitDateLabel} value={application.visitDate} />
              {application.applicantTime && (
                <DetailRow label="이용 시간" value={application.applicantTime} />
              )}
              {/* 인원을 받지 않는 타입(기자단)은 0/0으로 저장되므로 줄을 그리지 않는다 —
                  그리면 "성인 0명 · 소아 0명"이 남는다. */}
              {fields.collectsHeadcount && (
                <>
                  <DetailRow label="성인 인원" value={`${application.numAdults}명`} />
                  <DetailRow label="소아 인원" value={`${application.numChildren}명`} />
                </>
              )}
              {/* 캠페인이 정의한 추가 질문의 답변 — 기본 항목 아래에 이어 붙인다.
                  미응답 필드는 그리지 않는다(어드민과 다르다: 본인은 자기가 안 적은 걸
                  이미 알고, 빈 줄이 늘어나면 카드가 길어진다). */}
              {extraAnswers
                .filter((a) => a.value)
                .map((a) =>
                  a.files?.length ? (
                    <div key={a.fieldId} className="space-y-1">
                      <span className="text-muted-foreground">{a.label}</span>
                      <AttachmentLinkList
                        applicationId={application.id}
                        items={a.files}
                        labelOf={() => '첨부'}
                        createUrl={createApplicationAttachmentUrlAction}
                      />
                    </div>
                  ) : (
                    <DetailRow key={a.fieldId} label={a.label} value={a.value} />
                  ),
                )}
              <DetailRow
                label="현재 상태"
                value={applicationStatusLabel(application.status, campaign.campaignType, paysFee)}
              />
            </div>

            {/* 확정 시 낸 정보. 관리자가 대신 확정해 준 건은 이 폼을 본 적이 없어
                필수가 비어 있을 수 있으므로, 그때는 채우라고 알린다. */}
            {showsConfirmationAnswers(campaign.extraConfirmationFields, application.status) && (
              <SubSection title="확정 정보">
                {missingConfirmation.length > 0 && (
                  <p className="text-destructive text-sm">
                    아직 입력하지 않은 항목이 {missingConfirmation.length}개 있습니다. 위 [확정 정보
                    수정]에서 채워주세요.
                  </p>
                )}
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  {confirmationAnswers
                    .filter((a) => a.value)
                    .map((a) =>
                      a.files?.length ? (
                        <div key={a.fieldId} className="space-y-1">
                          <span className="text-muted-foreground">{a.label}</span>
                          <AttachmentLinkList
                            applicationId={application.id}
                            items={a.files}
                            labelOf={() => '첨부'}
                            createUrl={createApplicationAttachmentUrlAction}
                          />
                        </div>
                      ) : (
                        <DetailRow key={a.fieldId} label={a.label} value={a.value} />
                      ),
                    )}
                </div>
              </SubSection>
            )}
          </Group>

          {/* 운영·업체가 **나에게 준 것**. 읽기 순서를 지금 할 일(진행 안내) → 내가 낸
              것(신청 정보) → 받은 것 → 내가 낼 것(제출 폼) → 낸 것(제출한 내용)으로
              둔다. 아직 전달 전이면 아무것도 그리지 않는다 — 빈 자리는 "누락"으로
              읽히고, 「진행 안내」의 확정 문구가 이미 "별도 안내드립니다"를 맡고 있다. */}
          {showsUsageInfo(application.status) &&
            hasUsageInfo(usageFiles, application.usageNote) && (
              <Group
                title="이용 정보"
                description={
                  application.usageInfoUpdatedAt
                    ? `${formatKstDateTime(application.usageInfoUpdatedAt)} 전달`
                    : undefined
                }
              >
                {application.usageNote && (
                  <p className="bg-muted rounded-md p-3 text-sm whitespace-pre-wrap">
                    {application.usageNote}
                  </p>
                )}
                {/* 비공개 버킷이라 누를 때 서명 URL을 받는다. 검수용 첨부와 달리 새 탭이
                  아니라 **내려받는다** — 현장에서 보여줄 파일이라 손에 쥐어야 한다. */}
                <AttachmentLinkList
                  applicationId={application.id}
                  items={usageFiles}
                  labelOf={() => '다운로드'}
                  createUrl={createApplicationAttachmentUrlAction}
                  download
                />
              </Group>
            )}

          {application.status === 'awaiting_return' && (
            /* 순서(2026-11 운영 요청으로 2026-08-10 회의안에서 바꿨다): 사진 다운로드
               → 스폰서 배너 → 개인정보활용동의서 → 후기 URL 및 관련 자료 제출. 앞의
               둘은 **글을 쓰는 동안 필요한 자료**라 한 덩어리로 묶고, 제출은 다 쓴
               뒤의 행동이라 다음 덩어리로 뗀다 — 같은 굵기로 나열하면 "받아야 할
               것"과 "내야 할 것"이 구분되지 않는다. 동의서 다운로드·자필 서명 안내는
               첨부 칸 바로 위에 붙도록 제출 폼 쪽(ReturnContentForm)으로 옮겼다. */
            <Group
              title="콘텐츠 작성 자료"
              description="글을 쓰는 동안 필요한 자료입니다. 내려받아 사용해주세요."
            >
              {/* 각 자료는 자기 소제목을 들고 있어(사진 다운로드·스폰서 배너) 안쪽에도
                  구분선을 준다 — 배너 미리보기·사진 그리드가 섞여 세로로 길어지면
                  어디부터가 다음 자료인지 흐려진다. */}
              <div className="flex flex-col divide-y [&>*]:py-4 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
                {/* 수급 자료 전달은 **기자단 전용 업무다**(2026-09-07 확인). 체험단에서
                    ContentAssetPending을 보여주면 오지 않을 자료를 기다리게 된다 —
                    어드민 쪽에도 올릴 자리가 없다. */}
                {isPaidArticle(campaign.campaignType) &&
                  (contentAssets.length > 0 ? (
                    <ContentAssetDownload urls={contentAssets} />
                  ) : (
                    <ContentAssetPending />
                  ))}
                <DisclosureBannerCopy paysFee={paysFee} />
              </div>
            </Group>
          )}

          {/* 마감이 지나도 이 블록은 닫지 않는다 — 늦었더라도 낼 수 있어야 회수가
              끝난다(2026-08-24 결정). 경고는 위 「진행 안내」가 담당한다. */}
          {application.status === 'awaiting_return' && (
            // 제목이 이 폼에서 **실제로 받는 것**에 따라 갈린다 — 기자단은 정산
            // 서류(신분증·통장·동의서)와 상단 노출 캡쳐를, 체험단 계열은 체험
            // 사진·영상을 함께 받아 양쪽 다 「관련 자료」가 있다. 없는 것을 제목에
            // 적으면 무엇을 더 내야 하는지 찾게 되므로, 자료 칸이 하나도 없을 때만
            // URL 전용 제목을 쓴다.
            <Group
              title={
                requiredDocs.length > 0 || showMedia
                  ? '후기 URL 및 관련 자료 제출'
                  : '후기 콘텐츠 URL 제출'
              }
            >
              {/* 반려로 되돌아온 건(rejected)만 지난 제출을 물려준다 — 첫 제출은
                  빈 폼이어야 하고, 승인·검수 중인 건은 이 폼 자체가 보이지 않는다. */}
              <ReturnContentForm
                applicationId={application.id}
                previousLinks={
                  returnContent?.status === 'rejected' ? returnContent.links : undefined
                }
                previousDocuments={
                  returnContent?.status === 'rejected' ? returnContent.documents : undefined
                }
                previousMedia={
                  returnContent?.status === 'rejected' ? returnContent.media : undefined
                }
                requiredDocs={requiredDocs}
                showCaptures={showCaptures}
                showMedia={showMedia}
                showPayoutNotice={paysFee}
              />
            </Group>
          )}

          {/* 제출한 뒤(검수 중·완료·재제출 요청)에는 무엇을 냈는지 확인할 자리가
              필요하다 — 이 단계에선 위의 자료·제출 폼이 모두 사라져 화면에 남는 게
              이것뿐이다. **현재 제출은 과거가 아니므로** 이력 창으로 보내지 않고
              여기 펼쳐 둔다. 지난 회차는 이력 창이 담당한다.
              서류는 비공개 버킷이라 누를 때 서명 URL을 새로 발급해 새 탭으로 연다. */}
          {currentAttempt && returnContent && (
            <Group
              title="제출한 내용"
              action={
                canEditReturn &&
                !editingReturn && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => setEditingReturn(true)}
                  >
                    제출 내용 수정
                  </Button>
                )
              }
            >
              {/* 수정은 같은 자리에서 한다 — 무엇을 고치는지 보면서 바꿀 수 있어야 하고,
                  다른 화면으로 보내면 「제출한 내용」과 폼을 오가며 대조해야 한다. */}
              {canEditReturn && editingReturn ? (
                <ReturnContentForm
                  applicationId={application.id}
                  previousLinks={returnContent.links}
                  previousDocuments={returnContent.documents}
                  previousMedia={returnContent.media}
                  // 수정은 원래 제출의 서류 요구를 따른다(editReturnContentAction과 같은
                  // 규칙) — 낸 뒤에 원고료 옵션이 바뀌어도 서류를 새로 받거나 빼지 않는다.
                  requiredDocs={requiredReturnDocuments(returnContent.documents.length > 0)}
                  showCaptures={showCaptures}
                  showMedia={showMedia}
                  // 원고료 안내는 제출 전에 읽히라고 두는 것이라 이미 낸 뒤인 수정에는 끈다.
                  showPayoutNotice={false}
                  editMode={{
                    onCancel: () => setEditingReturn(false),
                    onSaved: () => setEditingReturn(false),
                  }}
                />
              ) : (
                <ReturnAttemptList applicationId={application.id} attempts={[currentAttempt]} />
              )}
            </Group>
          )}

          <ApplicationHistoryDialog
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            campaignType={campaign.campaignType}
            changeHistory={changeHistory}
            confirmationFields={campaign.extraConfirmationFields}
            pastAttempts={pastAttempts}
            applicationId={application.id}
            locale={locale}
          />
        </CardContent>
      </Card>

      <ApplicationChangeDialogs state={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

// 관심사 하나 = 카드 안의 한 칸. 제목을 소제목(text-sm)보다 굵게 두는 이유는
// **안에 소제목이 또 들어오기 때문**이다 — 사진 다운로드·스폰서 배너는 각자
// h3를 들고 있어서, 묶음 제목이 같은 굵기면 위계가 사라져 항목이
// 그냥 줄줄이 나열된 것처럼 읽힌다(정리 전 화면이 그랬다).
function Group({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  // 제목 오른쪽 끝에 붙는 버튼(예: 「제출한 내용」의 [제출 내용 수정]).
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    // gap-4: 묶음 안의 블록 간격은 **블록 안의 간격보다 넉넉해야** 한다 — 신청
    // 정보의 격자가 gap-3인데 묶음도 gap-3이면 그 아래 「확정 정보」가 격자의
    // 다음 줄처럼 붙어 보인다.
    <section className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">{title}</h2>
          {description && <p className="text-muted-foreground text-sm">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

// 묶음 안의 하위 항목. 자체 소제목이 없는 블록(확정 정보)에 붙이는 것으로,
// 자기 소제목을 이미 들고 있는 공용 컴포넌트에는 쓰지 않는다.
function SubSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-start sm:gap-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}

function StatusGuide({
  status,
  campaignType,
  paysFee,
  returnContent,
  confirmationReviewStatus,
  confirmationReviewNote,
  dueDate,
  daysLeft,
  changeSummary,
  visitDate,
}: {
  status: ApplicationStatus;
  campaignType: CampaignType;
  // 원고료 지급 여부. 검수 승인(completed) 안내가 「모든 절차 완료」가 아니라 「지급
  // 준비」가 된다 — 원고료를 지급하는 체험단·PRO도 기자단처럼 지급 완료 단계가 남는다.
  paysFee: boolean;
  // 선정 건의 참여 확정 기한(이용일 3일 전 23:59)을 안내하는 데 쓴다.
  visitDate: string;
  returnContent?: ReturnContent;
  // 확정정보 검토 결과. 재제출 요청 사유는 리턴 콘텐츠 검수 메모와 같은 모양으로 띄운다.
  confirmationReviewStatus?: ConfirmationReviewStatus;
  confirmationReviewNote?: string;
  dueDate: string | null;
  // 음수면 마감이 그만큼 지났다는 뜻. 제출 가능 여부와는 무관하다.
  daysLeft: number | null;
  changeSummary: ApplicationChangeSummary;
}) {
  const returnLinks = returnContent?.links ?? [];
  const paid = isPaidArticle(campaignType);
  // 마감 안내 — dimmed가 아닌 동일 색상(강조)으로 노출 (2026-06-24 회의 Q2).
  // 정책 문구는 항상 노출하고, 구체적 마감일이 있으면 별도 줄로 함께 보여준다.
  //
  // 마감이 어느 규칙에서 나왔는지 — contentDueAtFor와 같은 두 갈래다. 체험단은 리턴
  // 대기로 넘어간 날, 기자단은 발행 가능일이 기준이고 양쪽 다 그 날 포함 10일이다.
  // 구체적 날짜는 아래 deadlineLine이 적는다 — 이 줄은 그 날짜가 어디서 왔는지다.
  const policyLine = paid
    ? `콘텐츠 등록기간: 발행 가능일로부터 ${RETURN_CONTENT_WINDOW_DAYS}일 이내`
    : `콘텐츠 등록기간: 체험 완료 후 ${RETURN_CONTENT_WINDOW_DAYS}일 이내`;
  // 마감이 지난 뒤에는 "까지"를 떼고 지났다는 사실을 표기에 담는다 — 폼이 열려
  // 있어도 기한을 넘겼다는 것은 감추지 않는다.
  const overdue = daysLeft != null && daysLeft < 0;
  const deadlineLine = dueDate
    ? overdue
      ? `마감일: ${dueDate} 24:00 (경과)`
      : `마감일: ${dueDate} 24:00까지`
    : null;
  // 마감 강조 문구 (마감 N일 전부터, 경과 후에는 계속). 경과 건은 제출을 막지
  // 않으므로 "낼 수 있다"와 "늦었다"를 한 문장에 함께 담는다 — 둘 중 하나만
  // 말하면 포기하거나 안심한다.
  const imminent = daysLeft != null && daysLeft <= RETURN_REMINDER_DAYS;
  const imminentLine =
    daysLeft == null
      ? null
      : daysLeft < 0
        ? `콘텐츠 등록 마감일이 ${-daysLeft}일 지났습니다. 지금도 제출할 수 있지만 지연 제출로 기록되며, 검수 시 확인됩니다.`
        : daysLeft === 0
          ? '오늘이 포스팅 마감일입니다. 오늘 안에 후기를 제출해주세요.'
          : `포스팅 마감일이 ${daysLeft}일 남았습니다.`;
  switch (status) {
    case 'pending':
      return (
        <p className="text-muted-foreground text-sm">검토 중입니다. {SELECTION_RESULT_NOTICE}</p>
      );
    case 'selected': {
      const deadline = confirmDeadlineNotice(campaignType, visitDate);
      return (
        <div className="space-y-1">
          <p className="text-sm text-blue-600">
            축하합니다, 선정되셨습니다! 아래 [참여 확정] 버튼을 눌러 실제 참여 의사를 확정해주세요.
            {paid
              ? ' 확정하면 바로 콘텐츠를 작성해 제출하실 수 있습니다.'
              : ' 확정 후 이용일에 맞춰 예약 정보를 안내드립니다.'}
          </p>
          {deadline && (
            <div className="text-muted-foreground flex items-start gap-2 text-sm">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{deadline}</span>
            </div>
          )}
        </div>
      );
    }
    // 확정정보를 낸 뒤 관리자 승인을 기다리는 구간. 재제출 요청을 받아도 상태는
    // 여기 머물기 때문에 하위 상태로 두 갈래를 가른다 — 리턴 콘텐츠 검수의
    // rejected 분기와 같은 모양이다.
    case 'confirmation_review':
      if (confirmationReviewStatus === 'rejected') {
        return (
          <div className="space-y-2">
            <div className="text-destructive flex items-start gap-2 text-sm">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                확정 정보 재제출이 필요합니다. 아래 사유를 확인하고 [확정 정보 수정]에서 다시
                제출해주세요.
              </span>
            </div>
            {confirmationReviewNote && (
              <div className="bg-muted rounded p-3 text-sm">
                <div className="text-muted-foreground mb-1">재제출 사유</div>
                <div className="whitespace-pre-wrap">{confirmationReviewNote}</div>
              </div>
            )}
          </div>
        );
      }
      return (
        <p className="text-sm text-blue-600">
          참여 확정 신청이 접수되었습니다. 제출하신 확정 정보를 관리자가 검토하고 있으며, 확인이
          끝나면 참여가 확정됩니다.
        </p>
      );
    case 'confirmed':
      return (
        <p className="text-sm text-blue-600">
          참여가 확정되었습니다. 이용일에 맞춰 예약 정보를 별도로 안내드립니다.
        </p>
      );
    case 'rejected':
      return <p className="text-muted-foreground text-sm">아쉽게도 선정되지 않았습니다.</p>;
    case 'in_progress':
      return (
        <p className="text-sm text-blue-600">
          현재 체험 진행 중입니다. 이용 완료 후 리턴 콘텐츠 제출을 요청드립니다.
        </p>
      );
    case 'awaiting_return': {
      // 마감 경과 건에 별도 분기를 두지 않는다 — 예전에는 여기서 "만료되었습니다,
      // 고객센터로 문의"만 남기고 제출 폼까지 닫았다. 지금은 아래 두 분기(재제출
      // 요청 / 첫 제출 대기)를 그대로 타고, 경과 사실은 deadlineLine·imminentLine이
      // 알린다. 할 일 안내와 경과 경고가 한 자리에 있어야 무엇을 해야 하는지가 남는다.
      if (returnContent?.status === 'rejected') {
        return (
          <div className="space-y-2">
            <div className="text-destructive flex items-start gap-2 text-sm">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>재제출이 필요합니다. 아래 메모를 확인 후 다시 제출해주세요.</span>
            </div>
            <p className="text-sm text-yellow-700">{policyLine}</p>
            {deadlineLine && <p className="text-sm text-yellow-700">{deadlineLine}</p>}
            {imminent && imminentLine && (
              <p className="text-destructive text-sm font-semibold">{imminentLine}</p>
            )}
            {returnContent.reviewNote && (
              <div className="bg-muted rounded p-3 text-sm">
                <div className="text-muted-foreground mb-1">검수 메모</div>
                <div className="whitespace-pre-wrap">{returnContent.reviewNote}</div>
              </div>
            )}
          </div>
        );
      }
      return (
        <div className="space-y-1 text-sm">
          <div className="flex items-start gap-2 text-yellow-700">
            <Clock className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {paid
                ? '참여가 확정되었습니다. 콘텐츠 가이드를 확인하고 발행한 뒤 URL을 제출해주세요.'
                : '체험이 끝났습니다. 후기 콘텐츠 URL을 제출해주세요.'}
            </span>
          </div>
          <p className="pl-6 text-yellow-700">{policyLine}</p>
          {deadlineLine && <p className="text-muted-foreground pl-6">{deadlineLine}</p>}
          {imminent && imminentLine && (
            <p className="text-destructive pl-6 font-semibold">{imminentLine}</p>
          )}
        </div>
      );
    }
    case 'under_review':
      return (
        <div className="space-y-2">
          <p className="text-muted-foreground text-sm">
            제출하신 후기를 검수 중입니다. 보강이 필요하면 별도 안내드립니다.
          </p>
          <SubmittedLinkList links={returnLinks} />
        </div>
      );
    case 'completed':
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm text-green-700">
            <CheckCircle className="h-4 w-4" />
            {paysFee
              ? '콘텐츠 제출이 완료되었습니다. 원고료 지급이 준비되면 안내드립니다.'
              : '모든 절차가 완료되었습니다. 감사합니다!'}
          </div>
          <SubmittedLinkList links={returnLinks} />
        </div>
      );
    case 'paid':
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm text-green-700">
            <CheckCircle className="h-4 w-4" />
            원고료 지급이 완료되었습니다. 참여해주셔서 감사합니다!
          </div>
          <SubmittedLinkList links={returnLinks} />
        </div>
      );
    case 'cancelled': {
      // 목록 카드와 같은 문구를 쓴다 — 검토 전 취소는 재신청이 되고 선정 이후
      // 취소는 불이익이 있어, "취소됨" 한 줄로는 알 수 없는 차이가 있다.
      const reason = closedReason(status, changeSummary.latestType, changeSummary.penaltyWaived);
      return (
        <div className="text-muted-foreground space-y-1 text-sm">
          <p className="font-medium">{reason?.label ?? '취소된 신청입니다.'}</p>
          {reason?.note && <p>{reason.note}</p>}
        </div>
      );
    }
    case 'no_show':
      return (
        <p className="text-destructive text-sm">
          노쇼로 기록되었습니다. 향후 서비스 이용에 불이익이 있을 수 있습니다.
        </p>
      );
  }
}

// 제출한 후기 글 목록. 여러 건이면 번호를 붙인다 — 한 건일 때 "(1/1)"은 군더더기다.
function SubmittedLinkList({ links }: { links: readonly ReturnLink[] }) {
  if (links.length === 0) return null;
  return (
    <ul className="space-y-1">
      {links.map((link, i) => (
        <li key={link.url}>
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary flex items-center gap-1 text-sm hover:underline"
          >
            <ExternalLink className="h-3 w-3 shrink-0" />
            제출한 후기 보기
            {links.length > 1 && ` (${i + 1}/${links.length})`}
          </a>
        </li>
      ))}
    </ul>
  );
}

// 새 링크 한 줄. 안정 key가 필요해 UUID를 만든다. 첫 렌더에는 쓰지 않는다(아래 links 초기화 참고).
const emptyLinkDraft = (key: string = crypto.randomUUID()): ReturnLinkDraft => ({
  key,
  url: '',
  bannerInserted: false,
  captures: [],
});

// 제출 내용 수정 모드(리턴 검수 중). 없으면 기존의 제출·재제출 폼이다.
interface ReturnContentEditMode {
  onCancel: () => void;
  onSaved: () => void;
}

function ReturnContentForm({
  applicationId,
  previousLinks,
  previousDocuments,
  previousMedia,
  requiredDocs,
  showCaptures,
  showMedia,
  showPayoutNotice,
  editMode,
}: {
  applicationId: string;
  // 검수 대기 중 제출 내용 수정(2026-11-20 운영 요청). 켜지면 달라지는 것:
  //   · 지난 값이 **현재 제출**이므로 배너 신고도 그대로 불러온다(재제출과 달리 반려
  //     사유가 없어 다시 확인받을 근거가 없다).
  //   · 파일 줄마다 [파일 교체]를 붙이고 「이전 제출」 뱃지를 끈다 — 지금 낸 파일이다.
  //   · editReturnContentAction으로 저장하고, 버튼이 [취소]·[수정 내용 저장]이 된다.
  editMode?: ReturnContentEditMode;
  // 반려되어 다시 내는 경우의 지난 제출 링크. URL·캡쳐는 그대로 물려주고
  // **배너 자기신고만 풀어서** 시작한다 — 반려 사유가 배너 누락인 경우가 많아
  // 이전 신고값을 그대로 두면 자기신고의 의미가 없어진다.
  previousLinks?: ReturnLink[];
  // 지난 제출 서류. 그대로 첨부된 상태로 시작해 **문제가 된 파일만 교체**하면 되게
  // 한다 — 통장 사본 하나 때문에 신분증까지 다시 올리는 것은 번거롭고, 같은 파일을
  // 또 올리면 스토리지도 두 번 쓴다.
  previousDocuments?: ReturnDocument[];
  // 지난 제출의 체험 사진·영상. 서류와 같은 이유로 그대로 첨부된 상태로 시작한다 —
  // 50MB 영상을 반려 때마다 다시 올리게 하면 현지 회선에서 그 자체가 벌칙이 된다.
  previousMedia?: ReturnMedia[];
  // 이 캠페인이 요구하는 서류 종류. 빈 배열이면 서류 블록이 아예 없다(체험단·이벤트·PRO).
  requiredDocs: readonly ReturnDocumentType[];
  // 상단 노출형 기자단만 링크마다 캡쳐 칸을 그린다.
  showCaptures: boolean;
  // 체험단 계열만 체험 사진·영상 칸을 그린다(선택 항목).
  showMedia: boolean;
  // 원고료가 있는 기자단만 제출 버튼 위에 지급 시점 안내를 띄운다.
  showPayoutNotice: boolean;
}) {
  // 링크 드래프트. **첫 렌더의 key는 결정적이어야 한다** — 이 폼은 서버가 아는 상태
  // (awaiting_return)로 그려져 SSR 마크업에 들어가고, key가 카드의 label·input id가
  // 된다. 초기화 함수에서 UUID를 만들면 서버와 브라우저가 서로 다른 값을 뽑아
  // hydration 불일치가 난다. 이후 사용자가 추가하는 링크는 클라이언트에서만 생기므로
  // UUID를 쓴다. key는 목록 안에서만 유일하면 되고 UUID와 `initial-n`은 겹치지 않는다.
  const [links, setLinks] = useState<ReturnLinkDraft[]>(() =>
    previousLinks && previousLinks.length > 0
      ? previousLinks.map((l, i) => ({
          key: `initial-${i}`,
          url: l.url,
          bannerInserted: editMode ? l.bannerInserted : false,
          // 상한을 넘는 레거시 값은 앞에서 잘라 받는다. 잘린 나머지는 이력이 계속
          // 참조하므로 고아가 되지 않는다.
          captures: l.captures.slice(0, RETURN_CAPTURE_MAX_COUNT),
        }))
      : [emptyLinkDraft('initial-0')],
  );
  // 종류별로 여러 장을 받는다(RETURN_DOCUMENT_MAX_COUNT) — 값은 항상 배열이고,
  // 아직 아무것도 안 올린 종류는 키가 없다. 재제출이면 지난 제출 서류로 채워 시작한다.
  const [docs, setDocs] = useState<Partial<Record<ReturnDocumentType, ReturnDocument[]>>>(() => {
    const initial: Partial<Record<ReturnDocumentType, ReturnDocument[]>> = {};
    for (const doc of previousDocuments ?? []) {
      (initial[doc.docType] ??= []).push(doc);
    }
    return initial;
  });
  // 체험 사진·영상. 저장은 한 배열이고(구분은 mimeType) 칸만 둘로 나뉘므로,
  // state도 하나로 두고 화면에 뿌릴 때만 종류별로 가른다.
  const [media, setMedia] = useState<ReturnMedia[]>(() => previousMedia ?? []);
  const images = media.filter((m) => !isVideoMedia(m.mimeType));
  const videos = media.filter((m) => isVideoMedia(m.mimeType));
  // 한쪽 칸이 바뀌면 다른 쪽은 그대로 두고 합친다.
  const setImages = (next: ReturnMedia[]) => setMedia([...next, ...videos]);
  const setVideos = (next: ReturnMedia[]) => setMedia([...images, ...next]);

  // 이어받은 경로 — 목록에서 빼도 스토리지에서 지우지 않고, 「이전 제출」로 표시한다.
  // 서류·캡쳐·사진·영상을 모두 담는다(버킷은 둘로 나뉘지만 표시 규칙은 같다).
  const preservedPaths = new Set([
    ...(previousDocuments ?? []).map((d) => d.path),
    ...(previousLinks ?? []).flatMap((l) => l.captures.map((c) => c.path)),
    ...(previousMedia ?? []).map((m) => m.path),
  ]);
  // 수정 모드에서 첨부 칸에 얹는 것 — 「이전 제출」 뱃지를 끄고(지금 낸 파일이다)
  // 파일마다 [파일 교체]를 붙인다.
  const attachmentEditProps = editMode ? { preservedLabel: null, replaceable: true } : {};
  const [error, setError] = useState<string | null>(null);
  // 제출을 한 번 누른 뒤부터 미입력 칸을 빨갛게 표시한다. 열자마자 전부 빨갛게
  // 두면 아직 하지 않은 일을 잘못한 것처럼 읽힌다.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [pending, startTransition] = useTransition();

  // 종류별 최소 1장 — 상한은 필드가 막고, 하한만 여기서 본다.
  const missingDocs = requiredDocs.filter((t) => (docs[t]?.length ?? 0) === 0);
  // 링크별 키워드 검사 결과. 카드가 훅을 들고 있고(배열 루프에서 훅을 못 부른다)
  // 여기서는 확인 창 판정에 쓸 수 있게 모으기만 한다. **인덱스가 아니라 안정 key로**
  // 잡는다 — 가운데 링크를 지웠을 때 결과가 한 칸씩 밀리지 않게.
  const [keywordStates, setKeywordStates] = useState<Record<string, KeywordCheckState>>({});
  // 카드의 effect 의존성이라 반드시 고정한다 — 매 렌더 새 함수면 계속 다시 돈다.
  const onKeywordState = useCallback((key: string, state: KeywordCheckState) => {
    setKeywordStates((prev) => (prev[key] === state ? prev : { ...prev, [key]: state }));
  }, []);
  const [keywordConfirmOpen, setKeywordConfirmOpen] = useState(false);

  // 채우는 즉시 빨간 표시가 사라지도록 파생값으로 계산한다.
  const emptyUrlKeys = links.filter((l) => !l.url.trim()).map((l) => l.key);
  const isMissing = (t: ReturnDocumentType) => submitAttempted && missingDocs.includes(t);
  const checking = links.some((l) => keywordStates[l.key]?.phase === 'checking');
  // 상태가 아직 없는 행은 idle로 보아 "확인 필요"로 친다 — 기본이 확인 받기다.
  const unconfirmed = links.filter((l) =>
    keywordCheckNeedsConfirm(keywordStates[l.key] ?? { phase: 'idle' }),
  );

  const patchLink = (key: string, next: ReturnLinkDraft) =>
    setLinks((prev) => prev.map((l) => (l.key === key ? next : l)));

  const removeLink = (key: string) => {
    setLinks((prev) => prev.filter((l) => l.key !== key));
    setKeywordStates((prev) => {
      const { [key]: _dropped, ...rest } = prev;
      return rest;
    });
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitAttempted(true);
    // 서버도 같은 규칙으로 다시 검증한다 — 여기서 막는 건 왕복을 아끼기 위한 것.
    if (emptyUrlKeys.length > 0 || missingDocs.length > 0) return;
    // 키워드가 빠졌거나 확인이 안 된 링크가 하나라도 있으면 위험을 알리고 고르게 한다.
    if (unconfirmed.length > 0) {
      setKeywordConfirmOpen(true);
      return;
    }
    submit();
  };

  const submit = () => {
    startTransition(async () => {
      const payload = {
        applicationId,
        links: links.map((l) => ({
          url: l.url,
          bannerInserted: l.bannerInserted,
          captures: l.captures,
        })),
        // 요구 순서대로 펼쳐 보낸다 — 서버가 종류별로 다시 세고 검증한다.
        documents: requiredDocs.flatMap((t) => docs[t] ?? []),
        media,
      };
      const result = editMode
        ? await editReturnContentAction(payload)
        : await submitReturnContentAction(payload);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // 수정은 폼을 비우지 않고 닫는다 — 서버 액션의 revalidatePath가 「제출한 내용」을
      // 새 값으로 다시 그린다.
      if (editMode) {
        toast.success('제출 내용을 수정했습니다.');
        editMode.onSaved();
        return;
      }
      toast.success('후기를 제출했습니다.', {
        description: '관리자 검수가 시작됩니다.',
      });
      setLinks([emptyLinkDraft()]);
      setDocs({});
      setMedia([]);
      setKeywordStates({});
      // 비운 폼이 그대로 빨갛게 남지 않도록 되돌린다.
      setSubmitAttempted(false);
    });
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      {/* 2026-08-10 회의가 정한 순서를 축에 맞게 옮겼다: 정산 서류는 **제출 단위**라
          위에 한 번, 캡쳐와 배너 신고는 **글 단위**라 각 링크 카드 안으로 들어간다.
          제목은 이 폼을 담는 Group이 들고 있다 — 여기서 또 그리면 같은 제목이 두 번
          나오고, 서류가 없는 타입(체험단)에서만 사라지는 비대칭이 생긴다. */}
      {requiredDocs.length > 0 && (
        <>
          {/* 동의서 양식 다운로드·자필 서명 안내는 첨부 칸 바로 위에 둔다(2026-11
              운영 요청) — 전자서명으로 낸 동의서의 재제출 요청을 줄이려는 것으로,
              안내를 읽은 자리에서 바로 올리게 한다. 서류 순서상 동의서가 첫 칸이다. */}
          {requiredDocs.includes('privacy_consent') && <PrivacyConsentDownload />}
          {preservedPaths.size > 0 && (
            <p className="text-muted-foreground text-xs">
              {editMode
                ? '제출한 파일이 그대로 첨부되어 있습니다. 바꿀 파일만 교체해주세요.'
                : '지난 제출 자료가 그대로 첨부되어 있습니다. 다시 올려야 하는 파일만 교체해주세요.'}
            </p>
          )}
          {requiredDocs.map((docType) => (
            <ReturnDocumentField
              key={docType}
              docType={docType}
              values={docs[docType] ?? []}
              disabled={pending}
              invalid={isMissing(docType)}
              preservedPaths={preservedPaths}
              {...attachmentEditProps}
              onChange={(next) => setDocs((prev) => ({ ...prev, [docType]: next }))}
            />
          ))}
        </>
      )}

      {/* 체험 사진·영상도 **제출 단위**라 서류와 같은 층에 둔다(글 단위인 캡쳐·배너
          신고는 아래 링크 카드 안이다). 선택 항목이므로 라벨에 * 가 없고, 하나도
          없이 제출해도 막히지 않는다. */}
      {showMedia && (
        <>
          <ReturnMediaImageField
            values={images}
            onChange={setImages}
            disabled={pending}
            preservedPaths={preservedPaths}
            {...attachmentEditProps}
          />
          <ReturnMediaVideoField
            values={videos}
            onChange={setVideos}
            disabled={pending}
            preservedPaths={preservedPaths}
            {...attachmentEditProps}
          />
        </>
      )}

      {links.map((link, index) => (
        <ReturnLinkCard
          key={link.key}
          applicationId={applicationId}
          link={link}
          index={index}
          removable={links.length > 1}
          showCaptures={showCaptures}
          disabled={pending}
          invalid={submitAttempted && emptyUrlKeys.includes(link.key)}
          preservedPaths={preservedPaths}
          {...attachmentEditProps}
          onChange={(next) => patchLink(link.key, next)}
          onRemove={() => removeLink(link.key)}
          onKeywordState={onKeywordState}
        />
      ))}

      {/* 상한에서는 잠그지 않고 감춘다 — 첨부 필드의 [파일 추가]와 같은 관례다. */}
      {links.length < RETURN_LINK_MAX_COUNT && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => setLinks((prev) => [...prev, emptyLinkDraft()])}
          >
            <Plus className="h-4 w-4" />
            링크 추가
          </Button>
          <span className="text-muted-foreground text-xs tabular-nums">
            {links.length} / {RETURN_LINK_MAX_COUNT}
          </span>
        </div>
      )}

      {error && <p className="text-destructive text-sm">{error}</p>}

      {/* 원고료 지급 시점 안내. 제출 직전에 읽히도록 버튼 바로 위에 둔다. 띄울지는
          호출부가 showPayoutNotice로만 정한다(수정 모드는 이미 낸 뒤라 false로 넘긴다). */}
      {showPayoutNotice && (
        <div className="bg-muted flex items-start gap-2 rounded-md p-3 text-sm">
          <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            [안내] 원고료는 콘텐츠 제출 후 2~3주 이내에 지급됩니다. (신분증/통장사본 등 제출 서류
            확인 완료 후 순차 지급)
          </p>
        </div>
      )}

      {/* 미입력이어도 버튼을 잠그지 않는다 — 눌러야 어느 칸이 비었는지 표시된다.
          비활성 버튼은 왜 못 누르는지 알려주지 못한다. 키워드 검사 결과도 제출을
          막지 않는다(확인 창으로 한 번 알리고 사용자가 고른다). 검사 중에만 잠깐
          잠그는데, 곧 나올 결과에 따라 확인 창이 뜰지가 갈리기 때문이다. */}
      {editMode ? (
        // 수정은 되돌아갈 길이 있어야 한다 — [취소]는 저장 없이 원래 「제출한 내용」으로
        // 돌아간다. 이 사이에 새로 올린 파일은 어디에도 참조되지 않아 고아 정리가 치운다.
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={editMode.onCancel}>
            취소
          </Button>
          <Button type="submit" disabled={pending || checking}>
            {pending ? '저장 중...' : checking ? '키워드 확인 중…' : '수정 내용 저장'}
          </Button>
        </div>
      ) : (
        <Button type="submit" disabled={pending || checking}>
          {pending ? '제출 중...' : checking ? '키워드 확인 중…' : '후기 제출'}
        </Button>
      )}

      <AlertDialog open={keywordConfirmOpen} onOpenChange={setKeywordConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {editMode ? '이대로 저장하시겠습니까?' : '이대로 제출하시겠습니까?'}
            </AlertDialogTitle>
            {/* 링크가 10개까지 가능하므로 어느 것이 걸렸는지 밝힌다 — 번호 없이
                경고만 뜨면 무엇을 고쳐야 하는지 알 수 없다. */}
            <AlertDialogDescription>
              {links.length > 1 &&
                `링크 ${unconfirmed
                  .map((l) => links.findIndex((x) => x.key === l.key) + 1)
                  .join(', ')}의 키워드를 확인하지 못했습니다. `}
              키워드가 포함되지 않은 경우 콘텐츠 승인이 거절될 수 있으며, 다음 캠페인 선정에
              불이익이 발생할 수 있습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={submit}>
              {editMode ? '저장하기' : '제출하기'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
