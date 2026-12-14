'use client';

import { AlertCircle, CheckCircle, Trash2, XCircle } from 'lucide-react';
import { useState, useTransition, type ReactNode } from 'react';
import { toast } from 'sonner';

import { ApplicantSocials, ReturnContentStatusBadge } from '@/components/ApplicantReviewParts';
import { AttachmentField } from '@/components/AttachmentField';
import { AttachmentLinkList } from '@/components/AttachmentLinkList';
import { CollapsibleSection } from '@/components/CollapsibleSection';
import { ConfirmationHistory } from '@/components/ConfirmationHistory';
import { ConfirmDeadlineWarning } from '@/components/ConfirmDeadlineWarning';
import { ExtraAnswerFields } from '@/components/ExtraAnswerFields';
import { MannerScoreAdjustForm } from '@/components/MannerScoreAdjustForm';
import { MannerTemperature } from '@/components/MannerTemperature';
import { MapLinkText } from '@/components/MapLinkText';
import {
  ReservationActionButtons,
  ReservationHistoryList,
  ReservationLarkRecordLink,
  ReservationSectionBadges,
} from '@/components/ReservationRequestControls';
import { ReturnDocumentList } from '@/components/ReturnDocumentList';
import { ReviewKeywordCheck, useReviewKeywordChecks } from '@/components/ReturnKeywordStatus';
import { ReturnLinkReviewCard } from '@/components/ReturnLinkReviewCard';
import { ReturnMediaGrid } from '@/components/ReturnMediaGrid';
import { ReturnSubmissionHistory } from '@/components/ReturnSubmissionHistory';
import { VerifiedSocialBadges } from '@/components/SocialVerifiedInfo';
import { SortableImageField } from '@/components/SortableImageField';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/components/ui/utils';
import {
  UnsavedChangesGuard,
  useUnsavedChanges,
  useUnsavedChangesGuard,
} from '@/components/UnsavedChangesGuard';
import { VisitTimePicker } from '@/components/VisitTimePicker';
import { updateApplicationContentAssetsAction } from '@/lib/actions/application-assets';
import {
  createApplicationAttachmentUrlAction,
  deleteApplicationAttachmentAction,
  uploadApplicationAttachmentAction,
} from '@/lib/actions/application-attachments';
import {
  adjustVisitScheduleAction,
  cancelWithoutPenaltyAction,
  revertTerminalStatusAction,
  sendUnavailableNoticeAction,
  updateApplicationConfirmationAnswersAction,
} from '@/lib/actions/application-changes';
import { updateApplicationAdminMemoAction } from '@/lib/actions/application-memo';
import {
  createApplicationNoticeAction,
  deleteApplicationNoticeAction,
} from '@/lib/actions/application-notices';
import { reviewConfirmationAnswersAction } from '@/lib/actions/application-status';
import { updateApplicationUsageInfoAction } from '@/lib/actions/application-usage-info';
import {
  reviewReturnContentAction,
  updateContentDueDateAction,
} from '@/lib/actions/return-content';
import {
  APPLICATION_ADMIN_MEMO_MAX_LENGTH,
  APPLICATION_NOTICE_BODY_MAX_LENGTH,
  APPLICATION_NOTICE_TITLE_MAX_LENGTH,
  applicationFieldConfig,
  applicationStatusLabel,
  canAdminManageVisit,
  canEditConfirmationAnswers,
  canRevertTerminalStatus,
  changeEntryDiff,
  changeEntryReasonLabel,
  changeEntryTitle,
  CONTENT_ASSET_IMAGE_MAX,
  CONTENT_ASSET_IMAGE_OPTIMIZE,
  countScheduleChangeQuota,
  EXTRA_ANSWER_FILE_MAX_LABEL,
  EXTRA_ANSWER_FILE_MIME_TYPES,
  extraAnswerDrafts,
  formatKstDateTime,
  formatKstDueDate,
  hasUsageInfo,
  isConfirmedOrLater,
  isLateReturnSubmission,
  isPaidArticle,
  isReturnDeadlinePassed,
  latestCancelChange,
  missingRequiredExtraAnswers,
  revertTargetStatus,
  SCHEDULE_CHANGE_LIMIT,
  shiftedContentDueAt,
  showsConfirmationAnswers,
  showsUsageInfo,
  toExtraApplicationAnswers,
  USAGE_FILE_MAX_COUNT,
  USAGE_NOTE_MAX_LENGTH,
  validateExtraAnswerFile,
  visitWindowNotice,
  type AdminApplicationNoticeEntry,
  type ApplicantReviewView,
  type ApplicationChangeEntry,
  type ApplicationFieldConfig,
  type ApplicationStatus,
  type CampaignType,
  type ConfirmationReviewStatus,
  type ExtraAnswerDrafts,
  type ExtraApplicationAnswer,
  type ExtraApplicationAnswerView,
  type ExtraApplicationField,
  type PriorParticipation,
  type ReturnContent,
  type UsageFile,
  type VisitWindow,
} from '@/lib/domain';
import { DEFAULT_LOCALE } from '@/lib/i18n/config';

// 상세 창의 관심사 3분할. 항목이 계속 늘어 한 스크롤에 다 담으면 「선정 판단
// 근거」와 「일정 운영」과 「리턴 검수」가 뒤섞여 읽히지 않는다.
//   application — 선정·확인 판단에 필요한 것 (지원자·매너온도·블랙리스트·신청 내용·확정 정보)
//   schedule    — 이용일 운영과 그 이력
//   return      — 리턴 콘텐츠 마감·자료·검수
//   notice      — 진행 중 특이사항 안내(내보내기). 위 셋은 들어온 것을 보는 자리이고
//                 이 탭만 나가는 것을 만드는 자리라, 앞의 판단 흐름에 끼우지 않고 맨 뒤에 둔다.
export type DetailTab = 'application' | 'schedule' | 'return' | 'notice';

// URL의 ?tab= 을 allow-list로 통과시킬 때 쓴다 — 손으로 고친 값이 그대로 흘러들어
// 빈 탭을 열지 않게. 값 배열이 타입과 갈리지 않도록 satisfies로 묶는다.
export const DETAIL_TABS = [
  'application',
  'schedule',
  'return',
  'notice',
] as const satisfies readonly DetailTab[];

// Full applicant record: contact details, manner score, blacklist history,
// socials, return content + its review form. Campaign-agnostic — everything it
// renders comes from the one ApplicantReviewView — so both the per-campaign
// screen and the global list mount it unchanged.
export function ApplicantDetailDialog({
  view,
  pending,
  viewerRole,
  readOnly,
  onClose,
  onTransition,
  onReviewed,
  initialTab,
}: {
  view: ApplicantReviewView;
  pending: boolean;
  viewerRole: 'admin' | 'brand';
  readOnly: boolean;
  // 목록에서 **무엇을 보러 왔는지**가 분명할 때 그 탭으로 연다(「리턴 확인하기」).
  // 상태에서 파생하는 기본값보다 우선한다 — 누른 사람의 의도가 더 정확하다.
  initialTab?: DetailTab;
  onClose: () => void;
  onTransition: (to: ApplicationStatus) => void;
  onReviewed: () => void;
}) {
  const {
    application,
    priorParticipations,
    influencer,
    mannerScore,
    returnContent,
    adminMemo,
    blacklist,
    blacklistHistory,
    collectsApplicantTime,
    visitWindow,
    campaignType,
    paysFee,
    changeHistory,
    notices,
    extraAnswers,
    confirmationAnswers,
    confirmationFields,
    rawConfirmationAnswers,
    reservation,
    reservationHistory,
  } = view;
  // 타입별 라벨·인원 표시 — 인플루언서 화면과 같은 근거를 쓴다.
  const fields = applicationFieldConfig(campaignType);

  // 어떤 탭에 내용이 있는지 먼저 계산한다 — **빈 탭은 만들지 않는다.** pending 건에
  // 「리턴 콘텐츠」 탭을 띄우면 눌러도 아무것도 없고, 그 건에 무엇이 남았는지도
  // 탭 구성만 보고 알 수 없게 된다.
  const showsVisitManagement =
    viewerRole === 'admin' && !readOnly && canAdminManageVisit(application.status, campaignType);
  // 종료 상태 철회(취소·미선정) — 관리자 전용(서버도 requireAdmin). 되돌릴 근거가
  // 없는 건은 섹션 자체가 렌더되지 않는다(스냅샷 없는 옛 취소 건).
  // **showsVisitManagement와 동시에 참이 될 수 없다** — 저쪽은 진행 중인 단계
  // (canAdminManageVisit), 이쪽은 끝난 건이다. 이 창에서 앰버 카드가 둘로 늘지 않는
  // 근거이기도 하다(Section 주석 참고).
  const showsTerminalRevert =
    viewerRole === 'admin' && !readOnly && canRevertTerminalStatus(application.status);
  // 상태 칼럼의 "관리자 확정" 뱃지와 동일 조건 — 확정이 유효할 때만.
  const showsProxyConfirmation =
    application.confirmedByAdmin && isConfirmedOrLater(application.status);
  // 확정 정보는 입점사에게 보이지 않는다: 배송지·신분증 같은 값이 올 수 있어
  // 리턴 정산 서류와 같은 기준을 쓴다.
  const showsConfirmationInfo =
    viewerRole === 'admin' && showsConfirmationAnswers(confirmationFields, application.status);
  // 대행 확정 건은 필수가 비어 있다. 탭 뒤로 들어가면 아무도 찾지 못하므로
  // 트리거의 표시점 근거로도 쓴다(섹션 안의 「미기재 N」 뱃지와 같은 판정).
  const confirmationMissing = showsConfirmationInfo
    ? missingRequiredExtraAnswers(confirmationFields, rawConfirmationAnswers)
    : [];
  // 승인 대기 중인 일정 변경 요청 — VisitManagementSection이 같은 판정으로
  // 이용일 직접 변경을 막는다. 여기서는 어느 탭에 할 일이 있는지 알리는 몫이다.
  const pendingScheduleRequest = changeHistory.some(
    (e) => e.type === 'schedule_change_request' && e.status === 'pending',
  );
  // 지원건 메모는 **관리자 전용**이다(입점사는 이 모달을 readOnly로 열지만, 그것과
  // 무관하게 아예 보이지 않는다 — 확정 정보와 같은 기준). 상태와는 무관하다: 검토
  // 대기부터 취소 건까지 어느 단계에서나 남길 말이 생긴다.
  const showsAdminMemo = viewerRole === 'admin';
  // Lark 예약 요청. 관리자 전용(응답에도 관리자에게만 실린다).
  const showsReservation = viewerRole === 'admin' && Boolean(reservation);
  // [검수 완료]를 기다리거나 다시 보내야 하는 건은 탭에 점을 띄운다.
  const reservationNeedsAction =
    showsReservation && !readOnly && Boolean(reservation?.reviewable || reservation?.resend);
  const reviewable = application.status === 'under_review' && !readOnly;
  // 확정정보 검토 — 승인 / 재제출 요청. 확정 정보 자체가 관리자 전용이므로
  // (showsConfirmationInfo) 판정도 그 위에 얹는다.
  const confirmationReviewable =
    showsConfirmationInfo && !readOnly && application.status === 'confirmation_review';
  // 하단에 처리 버튼이 붙는 단계인가 — [닫기]의 폭과 정렬이 여기에 걸린다.
  const hasFooterActions =
    !readOnly && (application.status === 'pending' || application.status === 'selected');
  // 이용권·바우처 전달. **viewerRole을 보지 않는다** — 입점사도 자기 캠페인의
  // 이용권을 직접 올려 전달한다(서버가 canManageCampaign으로 최종 판정).
  const canEditUsageInfo = !readOnly && showsUsageInfo(application.status);
  // 특이사항 안내. **viewerRole도 지원 상태도 보지 않는다** — 운영 중 개별 연락이
  // 필요한 순간은 단계를 가리지 않고(검토 대기 지원자에게 서류를 더 요청하고, 지급
  // 완료 건에 정산 정정을 알린다), 입점사도 자기 캠페인 지원자에게 직접 보낸다
  // (이용권 전달과 같은 규약 — 서버가 canManageCampaign으로 최종 판정).
  // 보관 모드(readOnly)에서만 닫힌다: 삭제된 캠페인에 새 안내를 보낼 일은 없다.
  const canWriteNotice = !readOnly;
  const usageFiles = application.usageFiles ?? [];
  // 전달이 끝난 뒤 상태가 종료로 넘어가도(cancelled 등) 기록은 읽기 전용으로 남긴다.
  const hasUsageInfoValue = hasUsageInfo(usageFiles, application.usageNote);
  // 「참여 확정」 대행 안내는 확정 정보 옆(신청 정보 탭)에 있다 — 일정 탭 조건에서 뺀다.
  const hasScheduleTab =
    showsVisitManagement || canEditUsageInfo || hasUsageInfoValue || changeHistory.length > 0;
  // 기자단 건은 관리자가 「콘텐츠 작성용 사진」을 언제든 올릴 수 있어 이 탭이 항상
  // 있다. 체험단 건에는 그 자리가 없으므로(수급 자료는 기자단 전용 업무다) 마감이
  // 잡히거나 제출물이 생긴 뒤에만 보인다 — 입점사(readOnly)와 같은 조건이다.
  // 그러지 않으면 "아직 제출된 후기가 없습니다" 한 줄뿐인 탭이 남는다.
  const hasReturnTab =
    (!readOnly && isPaidArticle(campaignType)) ||
    Boolean(application.contentDueAt) ||
    Boolean(returnContent);

  const tabs: { key: DetailTab; label: string; alert: boolean }[] = [
    {
      key: 'application',
      label: '신청 정보',
      alert: confirmationMissing.length > 0 || confirmationReviewable || reservationNeedsAction,
    },
    ...(hasScheduleTab
      ? [{ key: 'schedule' as const, label: '이용 정보', alert: pendingScheduleRequest }]
      : []),
    ...(hasReturnTab ? [{ key: 'return' as const, label: '리턴 콘텐츠', alert: reviewable }] : []),
    // **조건 없이 항상 있다** — 안내는 모든 단계에서 보낼 수 있어야 하고, 보낸 기록도
    // 종료된 건에서 계속 읽혀야 한다. 그래서 탭 바는 이제 항상 두 개 이상이다.
    { key: 'notice' as const, label: '안내', alert: false },
  ];

  // **부르는 쪽이 지정한 탭만 연다.** 예전에는 `under_review`면 상태만 보고 리턴 탭을
  // 열어줬는데("이 창을 여는 이유가 대개 그것이다"), 목록에 「리턴 확인하기」라는 명시적
  // 진입점이 생기면서 그 추측이 오히려 틀렸다 — 검수 대기 건의 행 아무 데나 눌러도
  // 리턴 탭이 열려, 지원자·신청 내용을 보려고 연 경우에 매번 탭을 되돌려야 했다.
  // 이제 리턴 탭은 그것을 **겨냥해 누른 경로**(목록의 「리턴 확인하기」, 헤더 알림
  // 「리턴 검수」)에서만 열리고, 그 밖에는 언제나 신청 정보부터 보여준다.
  //
  // **있는 탭인지 확인하고 쓴다** — 조건에 따라 사라지는 탭들이라(hasReturnTab 등)
  // 없는 키를 넣으면 아무 탭도 선택되지 않는다.
  const requestedTab = initialTab && tabs.some((t) => t.key === initialTab) ? initialTab : null;
  const defaultTab: DetailTab = requestedTab ?? 'application';
  // **고른 탭을 지원 건 id와 함께 들고 있는다.** 골랐던 건과 지금 그리는 건이 다르면
  // 그 선택을 버리고 기본 탭으로 돌아간다 — 앞 건에서 보던 탭이 다음 건에 그대로
  // 열려 있으면, 그 건에서는 볼 일이 없는 자리를 매번 되돌리게 된다. id 없이 값만 들고 있으면 이 창이 재사용되거나
  // (Fast Refresh처럼) 상태가 살아남는 경로에서 그대로 물려받는다.
  const [picked, setPicked] = useState<{ id: string; tab: DetailTab } | null>(null);
  const chosen = picked?.id === application.id ? picked.tab : defaultTab;

  // 저장하지 않은 편집을 들고 닫으려 하면 되묻는다(UnsavedChangesGuard).
  // 닫히는 경로가 넷이지만(오버레이 클릭·ESC·헤더 X·하단 [닫기]) 앞의 셋은 Radix가
  // onOpenChange(false)로 모아 주므로 두 곳에서만 requestLeave를 부르면 전부 덮인다.
  //
  // 탭 패널이 forceMount라 **지금 보이지 않는 탭의 편집도 그대로 잡힌다** — 이용 정보를
  // 쓰다 다른 탭으로 옮긴 뒤 닫아도 되묻는다.
  const guard = useUnsavedChangesGuard(onClose);
  // 처리 결과로 지금 보고 있는 탭이 사라질 수 있다(체험 시작 → 「일정·이력」이
  // 빈 탭이 되는 경우). 없는 탭을 가리키면 아무것도 보이지 않으므로 첫 탭으로 돌린다.
  const active = tabs.some((t) => t.key === chosen) ? chosen : tabs[0].key;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // open=true로는 오지 않는다(controlled). 닫으려는 시도만 가로챈다.
        if (!open) guard.requestLeave();
      }}
    >
      {/* 내용이 길어질 수 있는 창(변경 이력·이용 정보 관리·후기 검수)이라 헤더와
          하단 버튼은 고정하고 가운데만 스크롤시킨다 — 전체를 스크롤시키면 [선정]
          같은 처리 버튼을 쓰려고 매번 끝까지 내려야 한다. */}
      <DialogContent
        className={cn(
          'flex max-w-2xl flex-col gap-0 p-0',
          // 탭이 있으면 **높이를 고정한다.** 내용 높이에 맞춰 두면 탭을 옮길 때마다
          // 창이 늘었다 줄어 눈이 계속 따라가야 하고, 아래 처리 버튼의 위치도 매번
          // 바뀐다. 고정하면 탭 전환이 안쪽 스크롤만 바꾼다. 큰 화면에서 끝없이
          // 길어지지 않게 상한도 함께 둔다.
          // 탭이 하나뿐이면 전환이 없으므로 내용에 맞춰 줄인다 — 빈 공간만 남는다.
          tabs.length > 1 ? 'h-[min(85dvh,56rem)]' : 'max-h-[90dvh]',
        )}
      >
        <UnsavedChangesGuard guard={guard}>
          <DialogHeader className="shrink-0 border-b p-6 pr-12">
            <DialogTitle className="flex items-center gap-2">
              지원 상세 정보
              <VerifiedSocialBadges map={influencer.verifiedSocials ?? {}} />
            </DialogTitle>
            <DialogDescription>{influencer.name}님의 지원 정보를 확인하세요</DialogDescription>
          </DialogHeader>

          <Tabs
            value={active}
            onValueChange={(v) => setPicked({ id: application.id, tab: v as DetailTab })}
            className="min-h-0 flex-1 gap-0"
          >
            {/* 탭이 하나뿐이면 고를 것이 없으므로 바를 눈에서 지운다. 관리자는 세 탭이
              거의 항상 있고(이용일 관리는 pending부터 열린다 — canAdminManageVisit),
              한 탭만 남는 건 이력도 제출물도 없는 건을 입점사가 볼 때다.
              지우되 **DOM에서 빼지는 않는다** — 패널의 aria-labelledby가 트리거를
              가리키므로 없애면 이름 없는 탭패널이 남는다. */}
            <div className={tabs.length > 1 ? 'shrink-0 border-b px-6 py-3' : 'sr-only'}>
              <TabsList className="w-full">
                {tabs.map((t) => (
                  <TabsTrigger key={t.key} value={t.key} className="gap-1.5">
                    {t.label}
                    {/* 탭은 내용을 감추므로 다른 탭에 할 일이 있다는 것 자체를 알려야
                      한다 — 라벨을 늘리면 좁은 pill에서 줄이 깨져 점으로 띄운다. */}
                    {t.alert && (
                      <span
                        className="bg-destructive size-1.5 shrink-0 rounded-full"
                        aria-label="확인 필요"
                      />
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>

            <TabPanel value="application">
              <TabStack>
                {/* 끝난 건에서 이 창에 남은 **유일한 처리**라 맨 위에 둔다 — 아래
                    네 칸은 전부 읽기용이고, 묻혀 있으면 스크롤해야 찾는다.
                    「이용 정보」 탭이 아니라 여기 있는 이유: 미선정 건에는 그 탭이
                    아예 없다(이용 정보도, 변경 이력도 없다). 같은 기능을 상태에 따라
                    다른 탭에 두면 어디서 하는 일인지 매번 다시 배워야 한다. */}
                {showsTerminalRevert && (
                  <TerminalRevertSection
                    applicationId={application.id}
                    status={application.status}
                    campaignType={campaignType}
                    paysFee={paysFee}
                    changeHistory={changeHistory}
                    onDone={onReviewed}
                  />
                )}

                {/* 참여 확정 직후 운영자가 이 창을 여는 이유가 대개 예약 검수라 위쪽에
                    둔다. 관리자 전용 — 입점사 응답에는 reservation이 실리지 않는다. */}
                {showsReservation && reservation && (
                  <Section
                    title="예약 요청"
                    badge={<ReservationSectionBadges state={reservation} />}
                    description={
                      reservation.reviewable
                        ? reservation.optedOut
                          ? '「예약 요청 안 함」 캠페인입니다. [검수 완료]를 누르면 예약 현황 시트에만 기록하고 Lark 예약 문서에는 기록하지 않습니다.'
                          : reservation.managerMissing
                            ? '이 캠페인은 예약 담당자가 지정되지 않았습니다. [검수 완료]를 누르면 시트에는 기록되지만 Lark 예약 문서에는 기록되지 않으니 캠페인 수정에서 먼저 지정해 주세요.'
                            : '희망 이용 일시·인원을 확인한 뒤 [검수 완료]를 누르면 Lark 예약 문서와 예약 현황 시트에 기록됩니다. 채널 알림은 Lark 예약 문서의 자동화가 보냅니다.'
                        : 'Lark 예약 문서에 반영한 예약 요청·변경·취소 기록입니다. 「예약 완료」는 예약 현황 시트의 체크를 옮겨 온 표시입니다.'
                    }
                  >
                    {!readOnly && (reservation.reviewable || reservation.resend) && (
                      <div className="flex flex-wrap gap-2">
                        <ReservationActionButtons
                          applicationId={application.id}
                          state={reservation}
                          onDone={onReviewed}
                        />
                      </div>
                    )}
                    <ReservationLarkRecordLink state={reservation} />
                    <ReservationHistoryList entries={reservationHistory ?? []} />
                  </Section>
                )}

                <Section title="지원자">
                  <DetailGrid>
                    <DetailItem label="이름" value={influencer.name} />
                    <DetailItem label="이메일" value={influencer.email} />
                    <DetailItem label="연락처" value={influencer.phone} />
                  </DetailGrid>
                  {(influencer.blogUrl || influencer.instagramUrl || influencer.youtubeUrl) && (
                    <SubGroup title="소셜미디어">
                      <ApplicantSocials socials={influencer.verifiedSocials} />
                    </SubGroup>
                  )}
                </Section>

                {/* 지원자 바로 아래 — 「이 사람이 이 캠페인을 전에 해 봤는가」는 누구인지와
                    같은 층의 판단 근거다. 관리자 전용(입점사 응답엔 실리지 않는다). */}
                {priorParticipations && priorParticipations.length > 0 && (
                  <PriorParticipationsSection
                    entries={priorParticipations}
                    campaignType={campaignType}
                    paysFee={paysFee}
                    visitDateLabel={fields.visitDateLabel}
                  />
                )}

                <Section title="매너 온도">
                  <MannerTemperature score={mannerScore} />
                  {viewerRole === 'admin' && !readOnly && (
                    <MannerScoreAdjustForm
                      influencerId={influencer.id}
                      currentScore={mannerScore}
                    />
                  )}
                </Section>

                {(blacklist || (blacklistHistory && blacklistHistory.length > 0)) && (
                  <Section
                    title="블랙리스트"
                    badge={
                      blacklist ? (
                        <Badge variant="destructive">등록됨</Badge>
                      ) : (
                        <span className="text-muted-foreground text-sm">현재 미등록</span>
                      )
                    }
                  >
                    {blacklist && (
                      <p className="text-sm whitespace-pre-wrap">
                        {blacklist.reason || '등록된 사유가 없습니다.'}
                      </p>
                    )}
                    {/* 지금 등록 상태인지(위 뱃지·사유)가 판단의 근거고, 등록·해제가
                      오간 기록은 필요할 때만 편다. */}
                    {blacklistHistory && blacklistHistory.length > 0 && (
                      <CollapsibleSection
                        value="blacklist-history"
                        title="블랙리스트 변경 이력"
                        count={blacklistHistory.length}
                      >
                        <ul className="space-y-1.5">
                          {blacklistHistory.map((h, i) => (
                            <li key={i} className="border-muted border-l-2 pl-2.5 text-sm">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium">
                                  {h.action === 'add' ? '등록' : '해제'}
                                </span>
                                <span className="text-muted-foreground text-xs">
                                  {formatKstDateTime(h.at)} · {h.actorName}
                                </span>
                              </div>
                              {h.reason && (
                                <p className="text-muted-foreground break-words">{h.reason}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      </CollapsibleSection>
                    )}
                  </Section>
                )}

                <Section title="신청 내용">
                  <DetailGrid>
                    <DetailItem
                      label={fields.visitDateLabel}
                      value={
                        application.applicantTime
                          ? `${application.visitDate} ${application.applicantTime}`
                          : application.visitDate
                      }
                    />
                    {/* 인원을 받지 않는 타입(기자단)은 0/0으로 저장되므로 그리지 않는다. */}
                    {fields.collectsHeadcount && (
                      <DetailItem
                        label="인원"
                        value={`성인 ${application.numAdults}명 · 소아 ${application.numChildren}명`}
                      />
                    )}
                    {/* 캠페인이 정의한 추가 질문의 답변 — 기본 항목과 같은 그리드에 이어 붙인다.
                      정의 순서대로이고 미응답도 포함한다(관리자가 "안 적었다"를 알아야 한다).
                      긴 답변(여러 줄 텍스트)이 있을 수 있어 줄바꿈을 살린다. */}
                    {extraAnswers.map((a) =>
                      a.files?.length ? (
                        <SubGroup key={a.fieldId} title={a.required ? `${a.label} *` : a.label}>
                          <AttachmentLinkList
                            applicationId={application.id}
                            items={a.files}
                            labelOf={() => '첨부'}
                            createUrl={createApplicationAttachmentUrlAction}
                          />
                        </SubGroup>
                      ) : (
                        <DetailItem
                          key={a.fieldId}
                          label={a.required ? `${a.label} *` : a.label}
                          value={a.value || '—'}
                          mapLink={a.kind === 'map_link'}
                        />
                      ),
                    )}
                  </DetailGrid>
                </Section>

                {/* 신청 내용과 확정 정보 **사이**. 신청서에 적힌 값(위)과 확정 때 받은
                    값(아래) 둘 다에 대해 운영자가 남기는 말이라 그 사이가 맞다 —
                    맨 아래로 내리면 확정 정보가 긴 건에서 묻힌다. */}
                {showsAdminMemo && (
                  <AdminMemoSection
                    applicationId={application.id}
                    initialMemo={adminMemo}
                    editable={!readOnly}
                  />
                )}

                {showsConfirmationInfo && (
                  <ConfirmationInfoSection
                    applicationId={application.id}
                    fields={confirmationFields}
                    answers={rawConfirmationAnswers}
                    missing={confirmationMissing}
                    views={confirmationAnswers}
                    editable={!readOnly && canEditConfirmationAnswers(application.status, 'admin')}
                    reviewable={confirmationReviewable}
                    reviewStatus={application.confirmationReviewStatus}
                    reviewNote={application.confirmationReviewNote}
                    answersAt={application.confirmationAnswersAt ?? null}
                    campaignType={campaignType}
                    changeHistory={changeHistory}
                    onSaved={onReviewed}
                  />
                )}

                {/* 확정 정보 바로 뒤. 일정 탭에 뒀더니 「이용일 관리」·「변경 이력」
                  사이에서 무엇에 대한 말인지 짚기 어려웠다 — 이건 일정이 아니라
                  누가 확정했는지에 대한 기록이라 확정 정보 옆이 맞다. */}
                {showsProxyConfirmation && (
                  <Section title="참여 확정">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm text-blue-600">
                      <CheckCircle className="h-4 w-4" />
                      관리자가 참여를 대신 확정한 건입니다.
                      {application.confirmedAt && (
                        <span className="text-muted-foreground">
                          ({formatKstDateTime(application.confirmedAt)})
                        </span>
                      )}
                    </p>
                  </Section>
                )}
              </TabStack>
            </TabPanel>

            {hasScheduleTab && (
              <TabPanel value="schedule">
                <TabStack>
                  {/* 확정 직후 관리자가 이 탭에 오는 이유가 대개 이것이라 맨 위에 둔다 —
                    아래는 일정 변경·취소 같은 사후 운영 도구다. */}
                  {(canEditUsageInfo || hasUsageInfoValue) && (
                    <UsageInfoSection
                      applicationId={application.id}
                      initialFiles={usageFiles}
                      initialNote={application.usageNote ?? ''}
                      updatedAt={application.usageInfoUpdatedAt}
                      canEdit={canEditUsageInfo}
                    />
                  )}

                  {showsVisitManagement && (
                    <VisitManagementSection
                      applicationId={application.id}
                      visitDate={application.visitDate}
                      applicantTime={application.applicantTime}
                      collectsApplicantTime={collectsApplicantTime}
                      visitWindow={visitWindow}
                      fields={fields}
                      changeHistory={changeHistory}
                      status={application.status}
                      campaignType={campaignType}
                      contentDueAt={application.contentDueAt}
                      onDone={onReviewed}
                    />
                  )}

                  {changeHistory.length > 0 && (
                    <ChangeHistorySection entries={changeHistory} campaignType={campaignType} />
                  )}
                </TabStack>
              </TabPanel>
            )}

            {hasReturnTab && (
              <TabPanel value="return">
                <TabStack>
                  {application.contentDueAt && (
                    <ReturnDeadlineSection
                      applicationId={application.id}
                      status={application.status}
                      contentDueAt={application.contentDueAt}
                      readOnly={readOnly}
                    />
                  )}

                  {/* 수급 자료 전달은 **기자단 전용 업무다**(2026-09-07 확인) — 체험단
                      건에는 올릴 자리를 만들지 않는다. 서버 액션도 같은 조건으로
                      거절하고, 인플루언서 화면의 「사진 다운로드」도 같이 가린다. */}
                  {!readOnly && isPaidArticle(campaignType) && (
                    <ContentAssetsSection
                      applicationId={application.id}
                      initialUrls={application.contentAssetUrls ?? []}
                    />
                  )}

                  {returnContent ? (
                    <ReturnContentReviewSection
                      applicationId={application.id}
                      returnContent={returnContent}
                      contentDueAt={application.contentDueAt}
                      reviewable={reviewable}
                      onReviewed={onReviewed}
                    />
                  ) : (
                    <p className="text-muted-foreground text-sm">
                      아직 제출된 후기가 없습니다. 인플루언서가 제출하면 이 자리에서 검수합니다.
                    </p>
                  )}
                </TabStack>
              </TabPanel>
            )}

            <TabPanel value="notice">
              {/* key: 이 창은 지원 건을 갈아 끼우며 재사용되는데(목록에서 다음 건을
                  열면 같은 창이 그대로 쓰인다) 안내 목록을 로컬 상태로 들고 있어
                  앞 건의 목록이 물려 내려온다. id를 key로 주면 건이 바뀔 때 새로 만든다. */}
              <NoticeTabPanel
                key={application.id}
                applicationId={application.id}
                initialNotices={notices}
                canWrite={canWriteNotice}
              />
            </TabPanel>
          </Tabs>

          {/* 처리 버튼이 있는 건은 [닫기]를 왼쪽에 붙이고 처리를 오른쪽 끝으로 밀어
            둘의 역할을 가른다. flex-1을 늘 물려 두면 [닫기]가 줄의 절반을 차지해
            정작 눌러야 할 [선정]보다 커진다 — 버튼이 [닫기] 하나뿐일 때만 늘린다. */}
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-t p-6">
            <Button
              variant="outline"
              className={hasFooterActions ? '' : 'flex-1'}
              onClick={guard.requestLeave}
            >
              닫기
            </Button>
            {hasFooterActions && (
              <div className="ml-auto flex flex-wrap gap-3">
                {application.status === 'pending' && (
                  <>
                    <Button
                      variant="outline"
                      disabled={pending}
                      onClick={() => onTransition('rejected')}
                    >
                      <XCircle className="mr-2 h-4 w-4" />
                      거절
                    </Button>
                    <Button disabled={pending} onClick={() => onTransition('selected')}>
                      <CheckCircle className="mr-2 h-4 w-4" />
                      선정
                    </Button>
                  </>
                )}
                {application.status === 'selected' && (
                  <Button disabled={pending} onClick={() => onTransition('confirmed')}>
                    <CheckCircle className="mr-2 h-4 w-4" />
                    참여 확정
                  </Button>
                )}
              </div>
            )}
          </div>
        </UnsavedChangesGuard>
      </DialogContent>
    </Dialog>
  );
}

// 탭 하나의 스크롤 영역.
//
// forceMount + data-[state=inactive]:hidden 조합인 이유: 탭을 옮겼다 돌아와도
// **저장하지 않은 입력이 살아 있어야 한다** — 사진 순서(ContentAssetsSection),
// 확정 정보 편집(ConfirmationInfoSection), 열어 둔 이용일 조정 폼이 전부 로컬
// 상태다. Radix는 forceMount면 `hidden`을 붙이지 않으므로 숨김은 여기서 직접 한다.
// 덤으로 리턴 탭의 키워드 재조회(useReviewKeywordChecks)가 탭 전환마다 다시 돌지 않는다.
//
// display 유틸리티(flex 등)를 여기 두면 안 된다 — hidden을 덮어써 세 탭이 겹쳐 보인다.
function TabPanel({ value, children }: { value: DetailTab; children: ReactNode }) {
  return (
    <TabsContent
      value={value}
      forceMount
      className="min-h-0 overflow-y-auto p-6 data-[state=inactive]:hidden"
    >
      {children}
    </TabsContent>
  );
}

// 탭 안의 세로 리듬은 이 한 줄이 정한다 — 구분선과 위아래 여백을 부모가 주고,
// 각 섹션은 자기 바깥 여백(border-t·pt-*)을 갖지 않는다. 섹션을 추가·삭제·재배치해도
// 간격을 손볼 일이 없다(인플루언서 지원내역 상세와 같은 규약).
//
// 직접 자식만 한 칸이 되므로 **행을 프래그먼트로 묶지 않는다** — 묶으면 그 안의
// 섹션들이 구분선 없이 한 칸에 뭉친다.
function TabStack({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col divide-y [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
      {children}
    </div>
  );
}

// TabStack의 한 칸. **이 창의 모든 섹션은 예외 없이 이걸 쓴다.**
//
// 예전엔 섹션마다 제 나름의 껍데기를 들고 있었다 — 어떤 건 space-y-2, 어떤 건
// space-y-3, 어떤 건 `rounded-md border p-4` 카드, 어떤 건 제목조차 없는 맨
// 문단이었다. 한 화면에 세 종류의 여백과 두 종류의 제목이 섞여 "간격이 있는 데도
// 있고 없는 데도 있는" 상태가 됐고, 카드형 섹션은 위아래 구분선과 겹쳐 선이 두
// 줄로 보였다. 규칙을 여기 한 곳에 두면 그 어긋남이 구조적으로 불가능해진다.
//
// 척도: 제목→설명 4px, 머리→본문 10px, 칸 사이 20px(TabStack), 패널 안쪽 24px.
// 지원건별 운영자 메모. 회원 상세의 「관리자 메모」 카드와 같은 모양·같은 규약이되,
// 이쪽은 **건 단위**라 다이얼로그 안의 한 섹션으로 들어간다.
//
// 저장 뒤 부모를 갱신하지 않는다 — 화면에 보이는 값은 이미 이 컴포넌트의 state이고,
// 목록 쪽은 서버 액션의 revalidate가 맡는다. 여기서 부모를 다시 그리면 편집 중이던
// 다른 섹션(확정 정보 폼 등)의 로컬 상태까지 함께 날아간다.
function AdminMemoSection({
  applicationId,
  initialMemo,
  editable,
}: {
  applicationId: string;
  initialMemo?: string;
  editable: boolean;
}) {
  const [memo, setMemo] = useState(initialMemo ?? '');
  const [pending, startTransition] = useTransition();
  // 저장된 값과 같아지면 버튼을 잠근다 — 같은 내용을 두 번 저장할 이유가 없고,
  // 서버도 같은 값이면 쓰기를 건너뛴다.
  const [saved, setSaved] = useState(initialMemo ?? '');

  const save = () => {
    startTransition(async () => {
      const result = await updateApplicationAdminMemoAction({ applicationId, memo });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSaved(memo.trim());
      toast.success('메모를 저장했습니다.');
    });
  };

  // 보관 모드(삭제된 캠페인)에서는 읽기만 — 비어 있으면 섹션 자체를 그리지 않는다.
  if (!editable) {
    if (!memo.trim()) return null;
    return (
      <Section title="관리자 메모" description="관리자만 볼 수 있는 내부 메모입니다.">
        <p className="bg-muted rounded p-2.5 text-sm whitespace-pre-wrap">{memo}</p>
      </Section>
    );
  }

  return (
    <Section
      title="관리자 메모"
      htmlFor="admin-memo"
      description="관리자만 볼 수 있는 내부 메모입니다. 지원자와 입점사에게는 보이지 않습니다."
    >
      <Textarea
        id="admin-memo"
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        placeholder="예) 업체와 협의해 이용일을 따로 잡은 건. 담당자 통화 완료."
        rows={3}
        maxLength={APPLICATION_ADMIN_MEMO_MAX_LENGTH}
        disabled={pending}
      />
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending || memo.trim() === saved}
          onClick={save}
        >
          {pending ? '저장 중…' : '메모 저장'}
        </Button>
      </div>
    </Section>
  );
}

function Section({
  title,
  // 제목이 폼 컨트롤을 가리키는 섹션(마감일)은 라벨-컨트롤 연결을 유지한다.
  htmlFor,
  // 제목 옆에 붙는 상태 표시(재제출 차수·미기재 개수·검수 상태 등).
  badge,
  // 제목 오른쪽 끝에 붙는 조작(수정 버튼·소진 횟수).
  action,
  description,
  // 색을 가진 패널(앰버)은 설명도 그 색 계열로 맞춘다 — 기본 muted 회색을 그대로
  // 쓰면 같은 박스 안의 다른 안내 문구(text-amber-800)와 색이 갈린다.
  descriptionClassName,
  // 조작 패널만 배경·테두리를 갖는다 — 아래 VisitManagementSection 참고.
  className,
  children,
}: {
  title: string;
  htmlFor?: string;
  badge?: ReactNode;
  action?: ReactNode;
  description?: string;
  descriptionClassName?: string;
  className?: string;
  children: ReactNode;
}) {
  // 겉은 **클래스 없는 section**이고 꾸밈은 전부 안쪽 div가 진다. 이유:
  // TabStack이 칸 사이 간격을 `[&>*]:py-5 [&>*:first-child]:pt-0
  // [&>*:last-child]:pb-0`으로 주는데, 이 유틸들은 직접 자식의 **padding**을
  // 건드린다. 박스(p-4)를 직접 자식으로 두면 특이도가 같아 뒤에 오는 py-5·pt-0·pb-0이
  // 이겨서 — 카드 밖 여백은 사라지고 카드 **안쪽** 상단(첫 칸)·하단(마지막 칸)
  // 패딩이 0이 된다. 껍데기를 한 겹 두면 바깥 간격과 안쪽 패딩이 서로 다른 요소에
  // 걸려 부딪칠 수 없다.
  return (
    <section>
      <div className={cn('space-y-2.5', className)}>
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {/* font-semibold: 아코디언 섹션(변경 이력·제출 기록)의 트리거가
                  text-sm font-semibold라, Label 기본값(font-medium)을 그대로 쓰면
                  같은 층의 제목이 두 굵기로 갈린다. 굵은 쪽으로 맞춘다. */}
              <Label htmlFor={htmlFor} className="font-semibold">
                {title}
              </Label>
              {badge}
            </div>
            {action}
          </div>
          {description && (
            <p className={cn('text-muted-foreground text-xs', descriptionClassName)}>
              {description}
            </p>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}

// 같은 캠페인의 이전 참여(재참여 건에만). 지난 건은 이미 끝나 검수할 것이 없으므로
// 판단에 필요한 만큼만 — 언제 지원해 언제 이용했고, 어떻게 끝났고, 무엇을 올렸는지.
// 리턴 콘텐츠는 글 링크만 보여 준다(PriorParticipation 주석).
function PriorParticipationsSection({
  entries,
  campaignType,
  paysFee,
  visitDateLabel,
}: {
  entries: PriorParticipation[];
  campaignType: CampaignType;
  paysFee: boolean;
  visitDateLabel: string;
}) {
  return (
    <Section
      title="이전 참여"
      badge={<Badge variant="outline">재참여</Badge>}
      description={`이 지원자가 같은 캠페인에 먼저 참여한 기록입니다(${entries.length}회).`}
    >
      <ul className="space-y-3">
        {entries.map((p) => (
          <li key={p.applicationId} className="border-muted space-y-1 border-l-2 pl-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">
                {applicationStatusLabel(p.status, campaignType, paysFee)}
              </span>
              <span className="text-muted-foreground text-xs">
                신청일 {formatKstDateTime(p.appliedAt).slice(0, 10)} · {visitDateLabel}{' '}
                {p.applicantTime ? `${p.visitDate} ${p.applicantTime}` : p.visitDate}
              </span>
            </div>
            {p.returnLinks.length > 0 ? (
              <ul className="space-y-0.5">
                {p.returnLinks.map((url, i) => (
                  <li key={i} className="min-w-0">
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary block truncate hover:underline"
                    >
                      {url}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-xs">제출한 리턴 콘텐츠가 없습니다.</p>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

// 섹션 안의 하위 묶음(소셜미디어·제출 서류처럼 본문이 또 나뉘는 자리).
// 제목은 한 단계 낮춰 섹션 제목과 경쟁하지 않게 한다.
function SubGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-muted-foreground text-xs font-normal">{title}</Label>
      {children}
    </div>
  );
}

// 라벨-값 짝이 여러 개일 때의 격자. 세로 간격(gap-y)이 짝 안의 간격(space-y-1)보다
// 넉넉해야 어느 값이 어느 라벨의 것인지 읽힌다 — 둘이 비슷하면 격자가 뭉친다.
function DetailGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">{children}</div>;
}

// 마감일 하한 = KST 기준 내일. 서버(updateContentDueDateAction)가 "오늘 이후"를
// 요구하므로 달력도 같은 규칙으로 막는다. 브라우저 타임존이 아니라 KST 기준이어야
// 해외에서 접속한 운영자와 서버 판정이 어긋나지 않는다.
function tomorrowKst(): string {
  const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const kstTomorrow = new Date(kstNow.getTime() + 24 * 60 * 60 * 1000);
  return kstTomorrow.toISOString().slice(0, 10);
}

function ReturnContentReviewForm({
  applicationId,
  submittedAt,
  onReviewed,
}: {
  applicationId: string;
  // 지금 화면에 보이는 제출본의 시각. 서버가 이 값으로 "본 것에만 판정"을 확인한다.
  submittedAt: string;
  onReviewed: () => void;
}) {
  const [reviewNote, setReviewNote] = useState('');
  const [pending, startTransition] = useTransition();

  const dispatch = (decision: 'approve' | 'reject') => {
    if (decision === 'reject' && !reviewNote.trim()) {
      toast.error('재제출 사유를 입력해주세요.');
      return;
    }
    startTransition(async () => {
      const result = await reviewReturnContentAction({
        applicationId,
        decision,
        reviewNote: reviewNote.trim() || undefined,
        expectedSubmittedAt: submittedAt,
      });
      if (!result.ok) {
        toast.error(result.error);
        // 열린 창은 옛 제출본을 들고 있으므로 닫는다 — 다시 열면 새 내용을 읽는다.
        if (result.stale) onReviewed();
        return;
      }
      if (decision === 'approve') {
        toast.success('후기를 승인했습니다.', { description: '신청이 완료 처리됩니다.' });
      } else {
        toast.info('재제출을 요청했습니다.', {
          description: '인플루언서에게 메모가 노출됩니다.',
        });
      }
      onReviewed();
    });
  };

  return (
    // 위 목록과 판정을 가르는 선. 선 아래 여백은 칸 사이 간격(TabStack)과 같은
    // 20px로 둔다 — 여기가 이 섹션 안에서 가장 큰 경계다.
    <div className="space-y-3 border-t pt-5">
      <div className="space-y-2">
        <Label htmlFor={`review-note-${applicationId}`}>검수 메모 (재제출 시 필수)</Label>
        <Textarea
          id={`review-note-${applicationId}`}
          value={reviewNote}
          onChange={(e) => setReviewNote(e.target.value)}
          placeholder="예) 본문에 협찬 표기가 누락되어 있습니다. 공정위 가이드에 맞춰 보강 후 재제출 부탁드립니다."
          rows={3}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => dispatch('reject')}
          className="flex-1"
        >
          <XCircle className="mr-2 h-4 w-4" />
          재제출 요청
        </Button>
        <Button disabled={pending} onClick={() => dispatch('approve')} className="flex-1">
          <CheckCircle className="mr-2 h-4 w-4" />
          승인 (완료 처리)
        </Button>
      </div>
    </div>
  );
}

// 변경 이력 타임라인. 거절된 요청·취소·수정까지 전부 남긴다 — "왜 이 일정이
// 이렇게 됐는지"를 되짚을 수 있어야 문의 대응이 된다. 블랙리스트 이력과 같은
// 형태를 써서 상세 창 안에서 읽는 방식이 일관된다.
//
// 제목이 「일정 변경 이력」이 아니라 「변경 이력」인 이유: 이 원장에는 일정 건만
// 오는 게 아니다 — 신청 수정(application_edit), 확정 정보 수정(confirmation_edit),
// 참여 취소, 이용 불가 안내가 같은 표에 쌓인다. 「일정 변경 이력」이라 적어 두면
// 펼쳤을 때 제목과 내용이 어긋난다.
//
// 바깥 여백·구분선은 TabStack이 준다 — 여기서 들고 있으면 배치가 바뀔 때마다
// 이 파일을 고쳐야 한다.
function ChangeHistorySection({
  entries,
  campaignType,
}: {
  entries: ApplicationChangeEntry[];
  campaignType: CampaignType;
}) {
  return (
    <CollapsibleSection
      value="change-history"
      title="변경 이력"
      count={entries.length}
      // 이 탭을 여는 이유가 이력을 보는 것이다 — 접어 두면 한 줄짜리 빈 탭처럼 보이고
      // 클릭을 한 번 더 요구한다.
      defaultOpen
    >
      <ul className="space-y-2.5">
        {entries.map((entry) => (
          <li key={entry.id} className="border-muted border-l-2 pl-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{changeEntryTitle(entry, campaignType)}</span>
              <span className="text-muted-foreground text-xs">
                {formatKstDateTime(entry.at)} · {entry.actorName ?? '본인'}
              </span>
            </div>
            {changeEntryDiff(entry) && (
              <p className="text-muted-foreground">{changeEntryDiff(entry)}</p>
            )}
            {entry.reason && <p className="break-words">사유: {entry.reason}</p>}
            {entry.rejectReason && (
              <p className="text-destructive break-words">
                {changeEntryReasonLabel(entry.type)}: {entry.rejectReason}
              </p>
            )}
            {entry.adminNote && (
              <p className="text-muted-foreground break-words">메모: {entry.adminNote}</p>
            )}
          </li>
        ))}
      </ul>
    </CollapsibleSection>
  );
}

// 종료 상태 철회 — 실수로 **취소**되거나 **거절**된 지원건을 직전 상태로 되돌린다.
//
// 복구 대상은 revertTargetStatus가 정한다(취소는 원장 스냅샷, 미선정은 전이표).
// 되돌릴 근거가 없으면 **섹션을 아예 렌더하지 않는다** — 누르면 서버가 거절할 버튼을
// 두지 않는다(이용일 관리의 타입별 버튼 필터와 같은 규약).
//
// 정원 초과는 여기서 막지 않는다. 화면은 현재 점유 수를 모르므로 서버가 경고와 함께
// 숫자를 돌려주고(overCapacity), 그 숫자를 보여준 뒤 [그래도 철회]로 다시 부른다 —
// 예외를 만들 수 있는 사람이 관리자고, 모르고 넘어가는 것만 막으면 된다.
function TerminalRevertSection({
  applicationId,
  status,
  campaignType,
  paysFee,
  changeHistory,
  onDone,
}: {
  applicationId: string;
  // `cancelled` / `rejected`. 제목·문구와 서버가 남길 이력 종류가 여기서 갈린다.
  status: ApplicationStatus;
  campaignType: CampaignType;
  paysFee: boolean;
  // 복구 대상 상태·되돌릴 감점을 여기서 읽는다 — 이력은 이미 전량 내려와 있어
  // 추가 조회가 필요 없다(일정 변경 소진 횟수와 같은 방식). 미선정 건은 이력이
  // 비어 있는 것이 정상이다(거절은 원장에 남기지 않는다).
  changeHistory: ApplicationChangeEntry[];
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [adminNote, setAdminNote] = useState('');
  // 서버가 돌려준 정원 숫자. 채워지면 [그래도 철회]로 바뀐다.
  const [overCapacity, setOverCapacity] = useState<{ filled: number; totalSpots: number } | null>(
    null,
  );

  const restoredStatus = revertTargetStatus({
    status,
    campaignType,
    entriesNewestFirst: changeHistory,
  });
  // 취소 때 실제로 적용된 감점(음수). 철회는 이 값의 반대를 되돌린다 — 확인 창이
  // 몇 점을 복구하는지 그대로 보여준다. 거절에는 감점이 없어 0이다.
  const mannerDelta = latestCancelChange(changeHistory)?.mannerDelta ?? 0;
  // 취소로 무효가 된 일정 변경 요청은 되살리지 않는다 — 있을 때만 알린다.
  const hasVoidedRequest = changeHistory.some(
    (e) => e.type === 'schedule_change_request' && e.status === 'voided',
  );

  if (!restoredStatus) return null;

  const title = status === 'cancelled' ? '취소 철회' : '미선정 철회';
  const restoredLabel = applicationStatusLabel(restoredStatus, campaignType, paysFee);

  const close = () => {
    setOpen(false);
    setError(null);
    setAdminNote('');
    setOverCapacity(null);
  };

  const submit = (force: boolean) => {
    setError(null);
    startTransition(async () => {
      const result = await revertTerminalStatusAction({ applicationId, adminNote, force });
      if (!result.ok) {
        setError(result.error);
        setOverCapacity(result.overCapacity ?? null);
        return;
      }
      toast.success(
        `${title}했습니다. ${applicationStatusLabel(result.restoredStatus, campaignType, paysFee)} 상태로 복구되었습니다.`,
      );
      close();
      onDone();
    });
  };

  return (
    <Section
      title={title}
      description={
        status === 'cancelled'
          ? '취소된 건을 취소 직전 상태로 되돌립니다.'
          : '미선정 처리된 건을 검토 대기로 되돌립니다.'
      }
      descriptionClassName="text-amber-800"
      className="rounded-md border border-amber-300 bg-amber-50/50 p-4"
    >
      {!open && (
        <div className="space-y-2">
          <p className="text-sm">
            복구될 상태: <strong>{restoredLabel}</strong>
          </p>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)} disabled={pending}>
            {title}
          </Button>
        </div>
      )}

      {open && (
        <div className="space-y-3">
          <p className="text-sm">
            <strong>{restoredLabel}</strong> 상태로 되돌립니다.
            {mannerDelta !== 0 && ` 취소로 적용된 매너 온도 ${mannerDelta}점도 함께 복구됩니다.`}
          </p>
          <div className="space-y-1">
            <Label htmlFor="revert-note" className="text-xs">
              철회 사유 (선택, 인플루언서에게는 보이지 않습니다)
            </Label>
            <Textarea
              id="revert-note"
              rows={2}
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              placeholder={
                status === 'cancelled'
                  ? '예) 담당자 착오로 취소 처리, 업체 확인 후 복구'
                  : '예) 선정 대상을 잘못 골라 미선정 처리, 재심사 예정'
              }
            />
          </div>
          <p className="text-xs text-amber-800">
            알림톡은 발송되지 않습니다.
            {hasVoidedRequest && (
              <>
                <br />
                취소로 무효가 된 일정 변경 요청은 되살아나지 않습니다.
              </>
            )}
          </p>
          {/* 정원 초과 — 취소로 풀린 자리를 그 사이 다른 지원자가 채운 경우다.
              막지는 않지만 숫자를 보여준 뒤 한 번 더 누르게 한다. 미선정 철회는
              복구 대상이 검토 대기라 여기 걸리지 않는다. */}
          {overCapacity && (
            <p className="text-destructive text-xs">
              현재 {overCapacity.filled}/{overCapacity.totalSpots}명으로 정원이 찼습니다. 그래도
              철회하면 정원을 넘겨 기록됩니다.
            </p>
          )}
          {error && !overCapacity && <p className="text-destructive text-sm">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={close} disabled={pending}>
              닫기
            </Button>
            <Button size="sm" disabled={pending} onClick={() => submit(overCapacity !== null)}>
              {pending ? '처리 중...' : overCapacity ? '그래도 철회하기' : '철회하기'}
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}

// 운영자가 이용 건을 직접 손대는 처리 3종. 셋 다 "협의가 끝난 결과를 반영"하는
// 용도이며 체험 시작 전까지만 노출된다. 이용일 변경만은 업체 사유와 인플루언서
// 요청 대행 양쪽에 쓰이므로 창 안에서 주체를 고른다(1회 소진 여부가 갈린다).
type VisitAction = 'adjust' | 'notice' | 'cancel';
const VISIT_ACTIONS: readonly VisitAction[] = ['adjust', 'notice', 'cancel'];

// 기자단엔 이용일이 없으므로 「이용일 변경」이 「발행 가능일 조정」이 된다.
// 「이용 불가 안내」는 아예 보낼 상황이 없어 fields.showsUnavailableNotice가 감춘다.
function visitActionLabel(action: VisitAction, fields: ApplicationFieldConfig): string {
  if (action === 'adjust') return `${fields.visitDateShortLabel} 조정`;
  if (action === 'notice') return '이용 불가 안내';
  return '불이익 없이 취소';
}

// 남은 일정 변경 횟수. 관리자가 이력을 스크롤해 세지 않아도 판단할 수 있게
// 이용 정보 관리 머리에 상시 띄운다.
function ScheduleQuotaBadge({ used }: { used: number }) {
  const exhausted = used >= SCHEDULE_CHANGE_LIMIT;
  return (
    <Badge variant={exhausted ? 'destructive' : 'outline'} className="shrink-0 font-normal">
      일정 변경 {used}/{SCHEDULE_CHANGE_LIMIT}회 사용
    </Badge>
  );
}

function AdjustReasonOption({
  value,
  label,
  note,
}: {
  value: string;
  label: string;
  note: string;
}) {
  return (
    // 앰버 배경 위라 기본 테두리(border-input)와 hover(bg-accent)가 묻힌다 —
    // 선택지 자체를 카드처럼 만들어 테두리·배경으로 상태를 드러낸다.
    <Label
      htmlFor={`adjust-by-${value}`}
      className="bg-background/70 flex items-start gap-2 rounded-md border border-amber-300 p-2 text-sm font-normal transition-colors hover:border-amber-500 hover:bg-amber-100 has-[[data-state=checked]]:border-amber-600 has-[[data-state=checked]]:bg-amber-100"
    >
      <RadioGroupItem
        id={`adjust-by-${value}`}
        value={value}
        className="mt-0.5 border-amber-700 dark:bg-transparent"
      />
      <span>
        {label}
        <span className="text-muted-foreground block text-xs">{note}</span>
      </span>
    </Label>
  );
}

function VisitManagementSection({
  applicationId,
  visitDate,
  applicantTime,
  collectsApplicantTime,
  visitWindow,
  fields,
  changeHistory,
  status,
  campaignType,
  contentDueAt,
  onDone,
}: {
  applicationId: string;
  visitDate: string;
  applicantTime?: string;
  collectsApplicantTime: boolean;
  // 캠페인이 정한 이용 가능 기간·불가일. **기간만 하드**로 걸고 불가일은 회색 표시
  // + 경고에 그친다 — 여기는 업체와 협의를 마친 결과를 반영하는 자리라, 예외적으로
  // 휴무일에 받아주기로 한 건을 막으면 처리할 경로가 사라진다.
  visitWindow: VisitWindow;
  // 어떤 처리를 노출할지와 날짜 라벨이 여기서 나온다 — applicationFieldConfig 참조.
  fields: ApplicationFieldConfig;
  // 소진 횟수를 여기서 세기 위해 받는다 — 이력은 이미 전량 내려와 있어서 추가
  // 조회가 필요 없다.
  changeHistory: ApplicationChangeEntry[];
  // 옮긴 날짜가 참여 확정 기한을 넘기는지 경고하는 데 쓴다.
  status: ApplicationStatus;
  campaignType: CampaignType;
  // 체험단 리턴 대기 건은 이용일을 옮기면 리턴 마감도 같은 일수만큼 옮겨진다
  // (adjustVisitScheduleAction). 저장 전에 바뀔 마감을 미리 보여주는 데 쓴다.
  contentDueAt?: string | null;
  onDone: () => void;
}) {
  const [open, setOpen] = useState<VisitAction | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [newVisitDate, setNewVisitDate] = useState(visitDate);
  const [newApplicantTime, setNewApplicantTime] = useState(applicantTime ?? '');
  const [adminNote, setAdminNote] = useState('');
  const [reason, setReason] = useState('');
  // 조정을 누구 사정으로 기록할지. 기본은 업체 사정 — 인플루언서 요청 대행은
  // 1회를 깎으므로 관리자가 명시적으로 고르게 한다.
  const [requestedByInfluencer, setRequestedByInfluencer] = useState(false);

  const quotaUsed = countScheduleChangeQuota(changeHistory);
  const overLimit = quotaUsed + (requestedByInfluencer ? 1 : 0) > SCHEDULE_CHANGE_LIMIT;
  // 승인 대기 중인 요청이 있으면 여기서 날짜를 바꾸지 않는다 — 요청은 대기로 남고
  // 인플루언서 화면은 "확인 후 안내드립니다"에 머문 채 이용일만 바뀐다. 서버도
  // 같은 이유로 막으므로(adjustVisitScheduleAction) 여기서는 이유를 알려주는 몫이다.
  const pendingRequest = changeHistory.some(
    (e) => e.type === 'schedule_change_request' && e.status === 'pending',
  );
  // 리턴 마감이 함께 옮겨지는 건(체험단 리턴 대기)의 새 마감 미리보기. 서버와 같은
  // 함수(shiftedContentDueAt)로 계산한다 — 기자단은 다른 규칙(재계산)이라 띄우지 않는다.
  const shiftedDueAt =
    status === 'awaiting_return' && !isPaidArticle(campaignType) && contentDueAt && newVisitDate
      ? shiftedContentDueAt({
          previousVisitDate: new Date(visitDate),
          nextVisitDate: new Date(newVisitDate),
          currentDueAt: new Date(contentDueAt),
        })
      : null;

  const close = () => {
    setOpen(null);
    setError(null);
    setReason('');
    setAdminNote('');
    setRequestedByInfluencer(false);
    setNewVisitDate(visitDate);
    setNewApplicantTime(applicantTime ?? '');
  };

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) => {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(done);
      close();
      onDone();
    });
  };

  // **이 창에서 배경·테두리를 갖는 유일한 섹션이다.** 다른 칸은 구분선만으로
  // 나뉘고, 여기만 앰버로 띄워 "읽는 곳"과 "실제로 손대는 곳"을 가른다. 카드가
  // 둘 이상이면 그 구분이 사라지므로 다른 섹션에 테두리를 붙이지 않는다.
  return (
    <Section
      title={`${fields.visitDateShortLabel} 관리`}
      description="인플루언서와 협의를 마친 뒤 결과를 반영해 주세요."
      descriptionClassName="text-amber-800"
      // 요청이 몰리면 이력을 훑어 세는 건 불가능하다 — 판단 근거를 항상 띄운다.
      action={<ScheduleQuotaBadge used={quotaUsed} />}
      className="rounded-md border border-amber-300 bg-amber-50/50 p-4"
    >
      {open === null && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {VISIT_ACTIONS
              // 그 타입에 해당 없는 처리는 아예 감춘다 — 서버도 같은 근거로 막으므로
              // (adjustVisitScheduleAction / sendUnavailableNoticeAction) 누르면 실패할
              // 버튼을 두지 않는다.
              .filter((action) => action !== 'adjust' || fields.allowsScheduleChange)
              .filter((action) => action !== 'notice' || fields.showsUnavailableNotice)
              .map((action) => (
                <Button
                  key={action}
                  variant="outline"
                  size="sm"
                  onClick={() => setOpen(action)}
                  disabled={pending || (action === 'adjust' && pendingRequest)}
                >
                  {visitActionLabel(action, fields)}
                </Button>
              ))}
          </div>
          {pendingRequest && (
            <p className="text-xs text-amber-800">
              승인 대기 중인 일정 변경 요청이 있어 이용일을 직접 바꿀 수 없습니다. 목록의 [요청
              검토]에서 승인(협의한 날짜로 확정 가능) 또는 거절해 주세요.
            </p>
          )}
        </div>
      )}

      {open === 'adjust' && (
        <div className="space-y-3">
          <p className="text-sm">
            현재 {visitDate}
            {applicantTime ? ` ${applicantTime}` : ''}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="adjust-visitDate" className="text-xs">
                조정할 이용일
              </Label>
              <DatePicker
                id="adjust-visitDate"
                className="w-auto"
                value={newVisitDate}
                onChange={setNewVisitDate}
                placeholder="이용일 선택"
                fromDate={visitWindow.startAt}
                toDate={visitWindow.endAt}
              />
            </div>
            {collectsApplicantTime && (
              <div className="w-44 space-y-1">
                <Label htmlFor="adjust-applicantTime" className="text-xs">
                  이용 시간
                </Label>
                <VisitTimePicker
                  id="adjust-applicantTime"
                  value={newApplicantTime}
                  onChange={setNewApplicantTime}
                />
              </div>
            )}
          </div>
          {visitWindowNotice(visitWindow) && (
            <p className="text-muted-foreground text-xs">{visitWindowNotice(visitWindow)}</p>
          )}
          {/* 불가일도 저장은 된다 — 협의 결과를 반영하는 자리라 막지 않고 알린다. */}
          {visitWindow.blockedDates.includes(newVisitDate) && (
            <p className="text-xs text-yellow-700">
              {newVisitDate}은 이용 불가로 지정된 날짜입니다. 업체와 협의된 날짜가 맞는지 확인해
              주세요.
            </p>
          )}
          <div className="space-y-1.5">
            <Label className="text-xs">조정 사유</Label>
            <RadioGroup
              value={requestedByInfluencer ? 'influencer' : 'brand'}
              onValueChange={(v) => setRequestedByInfluencer(v === 'influencer')}
              className="gap-1.5"
            >
              <AdjustReasonOption
                value="brand"
                label="업체 사정"
                note="인플루언서 귀책이 아니므로 일정 변경 횟수를 소진하지 않습니다."
              />
              <AdjustReasonOption
                value="influencer"
                label="인플루언서 요청 (1:1 문의 접수)"
                note="본인이 요청한 변경이므로 일정 변경 1회를 소진합니다."
              />
            </RadioGroup>
          </div>
          <div className="space-y-1">
            <Label htmlFor="adjust-note" className="text-xs">
              조정 메모 (선택, 인플루언서에게는 보이지 않습니다)
            </Label>
            <Textarea
              id="adjust-note"
              rows={2}
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
            />
          </div>
          <p className="text-xs text-amber-800">협의를 마친 날짜만 입력해 주세요.</p>
          {shiftedDueAt && contentDueAt && (
            <p className="text-xs text-amber-800">
              콘텐츠 등록 마감일도 같은 일수만큼 함께 옮겨집니다: {formatKstDueDate(contentDueAt)} →{' '}
              {formatKstDueDate(shiftedDueAt.toISOString())}
            </p>
          )}
          <ConfirmDeadlineWarning
            status={status}
            campaignType={campaignType}
            visitDate={newVisitDate}
          />
          {/* 막지는 않는다 — 예외를 만들 수 있는 사람이 관리자고, 이력에 남아
              사후 확인이 된다. 모르고 넘어가는 것만 막으면 된다. */}
          {overLimit && (
            <p className="text-destructive text-xs">
              이미 일정 변경 {quotaUsed}회를 사용한 건입니다. 그래도 진행하면 한도를 넘겨
              기록됩니다.
            </p>
          )}
          {error && <p className="text-destructive text-sm">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={close} disabled={pending}>
              닫기
            </Button>
            <Button
              size="sm"
              disabled={pending || !newVisitDate}
              onClick={() =>
                run(
                  () =>
                    adjustVisitScheduleAction({
                      applicationId,
                      visitDate: newVisitDate,
                      applicantTime: collectsApplicantTime ? newApplicantTime : undefined,
                      requestedByInfluencer,
                      adminNote,
                    }),
                  '이용일을 조정했습니다.',
                )
              }
            >
              {pending ? '처리 중...' : '조정하기'}
            </Button>
          </div>
        </div>
      )}

      {(open === 'notice' || open === 'cancel') && (
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="visit-reason" className="text-xs">
              {open === 'notice' ? '이용 불가 사유' : '취소 사유'}
            </Label>
            <Textarea
              id="visit-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                open === 'notice'
                  ? '예) 해당 일자 업체 휴무'
                  : '예) 협의했으나 가능한 날짜가 없어 취소'
              }
            />
          </div>
          <p className="text-xs text-amber-800">
            {open === 'notice'
              ? '인플루언서에게 안내되고, 재조율은 1:1 문의로 이어집니다. 상태와 이용일은 그대로 유지됩니다.'
              : '업체 사정으로 진행이 불가한 건에만 사용해 주세요. 매너 온도는 깎이지 않습니다.'}
          </p>
          {error && <p className="text-destructive text-sm">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={close} disabled={pending}>
              닫기
            </Button>
            <Button
              size="sm"
              variant={open === 'cancel' ? 'destructive' : 'default'}
              disabled={pending || !reason.trim()}
              onClick={() =>
                open === 'notice'
                  ? run(
                      () => sendUnavailableNoticeAction({ applicationId, reason }),
                      '이용 불가 안내를 남겼습니다.',
                    )
                  : run(
                      () => cancelWithoutPenaltyAction({ applicationId, reason }),
                      '불이익 없이 취소했습니다.',
                    )
              }
            >
              {pending ? '처리 중...' : open === 'notice' ? '안내 발송하기' : '취소 처리하기'}
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}

// 리턴 제출 마감 표시 + 마감일 변경. status가 awaiting_return이면 (경과 여부와
// 무관하게) 관리자가 마감일을 바꿀 수 있다.
//
// **마감이 지나도 인플루언서 제출 폼은 닫히지 않는다** (2026-08-24 결정). 따라서
// 마감일 변경은 "폼을 다시 열어주는" 조치가 아니라 협의한 새 기한을 화면·독촉에
// 반영하는 조치다 — 뱃지도 「만료됨」(제출 불가로 읽힌다)이 아니라 「기한 경과」다.
function ReturnDeadlineSection({
  applicationId,
  status,
  contentDueAt,
  readOnly,
}: {
  applicationId: string;
  status: ApplicationStatus;
  contentDueAt: string;
  readOnly: boolean;
}) {
  const dueDate = formatKstDueDate(contentDueAt);
  const [newDueDate, setNewDueDate] = useState(dueDate);
  const [pending, startTransition] = useTransition();

  const passed = isReturnDeadlinePassed(contentDueAt, new Date());
  const canEdit = !readOnly && status === 'awaiting_return';

  const submit = () => {
    if (!newDueDate) {
      toast.error('마감일을 선택해주세요.');
      return;
    }
    startTransition(async () => {
      const result = await updateContentDueDateAction({ applicationId, newDueDate });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('마감일을 변경했습니다.', {
        description: `${newDueDate} 24:00까지 제출할 수 있습니다.`,
      });
    });
  };

  const statusBadgeEl = passed ? (
    <Badge variant="destructive">기한 경과</Badge>
  ) : status === 'awaiting_return' ? (
    <Badge variant="outline" className="border-yellow-600 text-yellow-700">
      제출 대기
    </Badge>
  ) : null;

  // 편집 가능(어드민·리턴 대기)하면 날짜 입력 자체가 마감일 표시 겸 변경 컨트롤이
  // 되므로 별도 읽기용 줄을 두지 않는다. 그 외(읽기전용·확정 이후 등)에는 읽기
  // 텍스트로만 보여준다.
  return (
    <Section
      title="콘텐츠 등록 마감"
      htmlFor={canEdit ? `due-${applicationId}` : undefined}
      badge={statusBadgeEl}
    >
      {canEdit ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <DatePicker
              id={`due-${applicationId}`}
              className="w-auto"
              value={newDueDate}
              onChange={setNewDueDate}
              // updateContentDueDateAction이 "오늘 이후"만 받으므로 달력에서도
              // 오늘까지는 못 고르게 한다 — 서버가 거절할 날짜를 굳이 보여주지 않는다.
              fromDate={tomorrowKst()}
              placeholder="마감일 선택"
            />
            <Button
              size="sm"
              disabled={pending || !newDueDate || newDueDate === dueDate}
              onClick={submit}
            >
              마감일 변경
            </Button>
          </div>
          {passed && (
            <p className="text-muted-foreground text-sm">
              기한이 지나도 인플루언서 제출 폼은 열려 있습니다. 협의해 기한을 다시 정했다면 그
              날짜로 바꿔주세요 — 마이페이지 안내와 임박 알림톡이 새 기한을 기준으로 다시 나갑니다.
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm">{dueDate} 24:00까지</p>
      )}
    </Section>
  );
}

// 콘텐츠 작성용 사진 (2026-08-10 회의). 관리자가 이 지원건에 올려주면 인플루언서가
// 리턴 콘텐츠를 쓸 때 지원내역 상세에서 내려받는다. 캠페인 상세 이미지와 같은 필드
// 컴포넌트를 쓰고 상한(25장)만 다르다.
//
// 저장은 자동이 아니라 명시적이다 — DnD로 순서를 만지는 도중 매번 저장되면 중간
// 상태가 인플루언서에게 보인다. 붙였다 떼는 작업이 끝난 뒤 한 번 누른다.
function ContentAssetsSection({
  applicationId,
  initialUrls,
}: {
  applicationId: string;
  initialUrls: string[];
}) {
  const [urls, setUrls] = useState(initialUrls);
  const [saved, setSaved] = useState(initialUrls);
  const [pending, startTransition] = useTransition();

  const dirty = urls.length !== saved.length || urls.some((u, i) => u !== saved[i]);
  // DnD로 바꾼 순서·새로 올린 사진도 저장 전에는 창을 닫으면 날아간다.
  useUnsavedChanges('content-assets', dirty);

  const submit = () => {
    startTransition(async () => {
      const result = await updateApplicationContentAssetsAction({ applicationId, urls });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSaved(urls);
      toast.success(
        urls.length === 0 ? '사진을 모두 삭제했습니다.' : `사진 ${urls.length}장을 저장했습니다.`,
      );
    });
  };

  return (
    <Section
      title="콘텐츠 작성용 사진"
      description={`인플루언서가 리턴 콘텐츠를 작성할 때 내려받아 쓰는 사진입니다 · 최대 ${CONTENT_ASSET_IMAGE_MAX}장 · 큰 사진은 긴 변 ${CONTENT_ASSET_IMAGE_OPTIMIZE.maxLongEdge}px로 자동 축소해 올립니다(원본 ${CONTENT_ASSET_IMAGE_OPTIMIZE.sourceMaxLabel} 이하) · 카드를 드래그해 순서를 바꾸면 그 순서대로 인플루언서에게 보입니다.`}
    >
      <SortableImageField
        value={urls}
        onChange={setUrls}
        max={CONTENT_ASSET_IMAGE_MAX}
        itemLabel="사진"
        disabled={pending}
        optimize={CONTENT_ASSET_IMAGE_OPTIMIZE}
      />
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={pending || !dirty} onClick={submit}>
          {pending ? '저장 중…' : '사진 저장'}
        </Button>
        {dirty && (
          <span className="text-muted-foreground text-xs">저장하지 않은 변경이 있습니다.</span>
        )}
      </div>
    </Section>
  );
}

// 확정 이후 인플루언서에게 전달하는 이용권·바우처와 안내 문구.
//
// ContentAssetsSection과 같은 **명시적 저장 + dirty 추적** 형태다. 다른 점 둘:
//   · 파일이 공개 URL이 아니라 비공개 버킷 경로다 — 인플루언서 화면도 서명 URL로 연다.
//   · 이미 저장된 파일은 preservedPaths로 넘겨 **여기서 스토리지를 건드리지 않는다.**
//     지우기는 저장 시 서버 액션이 한다(저장하지 않고 닫으면 DB가 죽은 경로를 가리킨다).
//     「이전 제출」 뱃지는 이 맥락에 맞지 않아 preservedLabel={null}로 끈다.
function UsageInfoSection({
  applicationId,
  initialFiles,
  initialNote,
  updatedAt,
  canEdit,
}: {
  applicationId: string;
  initialFiles: UsageFile[];
  initialNote: string;
  updatedAt?: string;
  canEdit: boolean;
}) {
  const [files, setFiles] = useState(initialFiles);
  const [note, setNote] = useState(initialNote);
  const [saved, setSaved] = useState({ files: initialFiles, note: initialNote });
  const [pending, startTransition] = useTransition();

  // 저장된 경로 — 이 목록에 있는 파일은 화면에서 빼도 스토리지를 건드리지 않는다.
  const savedPaths = new Set(saved.files.map((f) => f.path));
  const dirty =
    note !== saved.note ||
    files.length !== saved.files.length ||
    files.some((f, i) => f.path !== saved.files[i]?.path);
  // 읽기 전용 분기에서도 훅 순서가 같아야 하므로 조건부 return보다 위에 둔다.
  useUnsavedChanges('usage-info', canEdit && dirty);

  const submit = () => {
    startTransition(async () => {
      const result = await updateApplicationUsageInfoAction({ applicationId, files, note });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSaved({ files, note });
      toast.success('이용 정보를 전달했습니다.');
    });
  };

  if (!canEdit) {
    // 종료된 건 — 무엇을 보냈는지는 남기고 수정만 막는다.
    return (
      <Section
        title="전달한 이용 정보"
        description={updatedAt ? `${formatKstDateTime(updatedAt)} 전달` : undefined}
      >
        {note && <p className="bg-muted rounded-md p-3 text-sm whitespace-pre-wrap">{note}</p>}
        <AttachmentLinkList
          applicationId={applicationId}
          items={saved.files}
          labelOf={() => '첨부'}
          createUrl={createApplicationAttachmentUrlAction}
        />
      </Section>
    );
  }

  return (
    <Section
      title="이용 정보 전달"
      htmlFor={`usage-note-${applicationId}`}
      description={`이용권·바우처·예약 확인서와 안내 문구를 인플루언서에게 전달합니다 · 최대 ${USAGE_FILE_MAX_COUNT}개 · 개당 ${EXTRA_ANSWER_FILE_MAX_LABEL} 이하 · 알림톡은 최초 전달 시 1회만 발송됩니다.`}
    >
      <AttachmentField
        id={`usage-files-${applicationId}`}
        label="전달 파일"
        hint={`이미지 또는 PDF · ${EXTRA_ANSWER_FILE_MAX_LABEL} 이하`}
        max={USAGE_FILE_MAX_COUNT}
        values={files}
        onChange={setFiles}
        upload={async (file) => {
          const fd = new FormData();
          fd.append('file', file);
          fd.append('applicationId', applicationId);
          return uploadApplicationAttachmentAction(fd);
        }}
        adapter={{
          validate: validateExtraAnswerFile,
          remove: (path) => deleteApplicationAttachmentAction(path, applicationId),
          accept: EXTRA_ANSWER_FILE_MIME_TYPES,
          constraintHint: `이미지 또는 PDF · ${EXTRA_ANSWER_FILE_MAX_LABEL} 이하`,
        }}
        required={false}
        disabled={pending}
        preservedPaths={savedPaths}
        preservedLabel={null}
      />

      <div className="space-y-1.5">
        <Label htmlFor={`usage-note-${applicationId}`}>안내 문구</Label>
        <Textarea
          id={`usage-note-${applicationId}`}
          rows={5}
          maxLength={USAGE_NOTE_MAX_LENGTH}
          value={note}
          disabled={pending}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            '예약자명·이용 방법·현장 안내 등\n인플루언서 지원내역 상세에 그대로 보입니다.'
          }
        />
        <p className="text-muted-foreground text-right text-xs">
          {note.length} / {USAGE_NOTE_MAX_LENGTH}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending || !dirty} onClick={submit}>
          {pending ? '저장 중…' : '이용 정보 저장'}
        </Button>
        {dirty ? (
          <span className="text-muted-foreground text-xs">저장하지 않은 변경이 있습니다.</span>
        ) : (
          updatedAt && (
            <span className="text-muted-foreground text-xs">
              {formatKstDateTime(updatedAt)} 전달됨
            </span>
          )
        )}
      </div>
    </Section>
  );
}

// 특이사항 안내 탭. 보낸 목록을 **로컬 상태로 들고 있는다** — 이 창의 view는 페이지
// 데이터가 아니라 창이 열릴 때 한 번 조회한 스냅샷이라(getApplicationReviewDetailAction)
// revalidate로 갱신되지 않는다. 보낸 직후 목록에 나타나지 않으면 운영자가 같은 안내를
// 두 번 보낸다.
function NoticeTabPanel({
  applicationId,
  initialNotices,
  canWrite,
}: {
  applicationId: string;
  initialNotices: AdminApplicationNoticeEntry[];
  canWrite: boolean;
}) {
  const [notices, setNotices] = useState(initialNotices);

  return (
    <TabStack>
      {/* 이 탭을 여는 이유가 대개 「보내기」라 작성 폼을 위에 둔다 — 보낸 기록은
          그 아래에서 확인한다(이용 정보 탭과 같은 순서). */}
      {canWrite && (
        <NoticeComposeSection
          applicationId={applicationId}
          onSent={(notice) => setNotices((prev) => [notice, ...prev])}
        />
      )}
      <SentNoticesSection
        notices={notices}
        canRetract={canWrite}
        onRetracted={(noticeId) =>
          setNotices((prev) => prev.map((n) => (n.id === noticeId ? { ...n, retracted: true } : n)))
        }
      />
    </TabStack>
  );
}

// 안내 작성. 이용 정보 전달과 달리 **저장이 아니라 발송이다** — 한 번 누르면 알림톡이
// 즉시 나가고 문구를 고칠 수 없으므로, dirty를 들고 있다가 저장하는 대신 확인 창을
// 한 번 거치고 보낸 뒤 폼을 비운다.
//
// useUnsavedChanges에 물리는 이유는 UsageInfoSection과 같다 — 탭 패널이 forceMount라
// 쓰다가 다른 탭으로 옮긴 뒤 창을 닫아도 되묻게 된다.
function NoticeComposeSection({
  applicationId,
  onSent,
}: {
  applicationId: string;
  onSent: (notice: AdminApplicationNoticeEntry) => void;
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [pending, startTransition] = useTransition();

  const filled = title.trim().length > 0 && body.trim().length > 0;
  useUnsavedChanges('application-notice', title.length > 0 || body.length > 0);

  const send = () => {
    startTransition(async () => {
      const result = await createApplicationNoticeAction({ applicationId, title, body });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      onSent(result.notice);
      setTitle('');
      setBody('');
      toast.success(
        result.notice.alimtalkSentAt
          ? '안내를 전달하고 알림톡을 발송했습니다.'
          : '안내를 전달했습니다. 알림톡은 발송되지 않았습니다.',
      );
    });
  };

  return (
    <Section
      title="특이사항 안내"
      htmlFor={`notice-title-${applicationId}`}
      description="진행 중 알려야 할 일이나 요청을 인플루언서에게 전달합니다 · 지원 단계와 무관하게 언제든 보낼 수 있습니다 · 제목은 알림톡에 그대로 실리고 내용은 지원내역 상세에서 읽습니다."
    >
      <div className="space-y-1.5">
        <Label htmlFor={`notice-title-${applicationId}`}>안내 제목</Label>
        <Input
          id={`notice-title-${applicationId}`}
          maxLength={APPLICATION_NOTICE_TITLE_MAX_LENGTH}
          value={title}
          disabled={pending}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="예) 예약 시간 변경 안내"
        />
        <p className="text-muted-foreground text-right text-xs">
          {title.length} / {APPLICATION_NOTICE_TITLE_MAX_LENGTH}
        </p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`notice-body-${applicationId}`}>안내 내용</Label>
        <Textarea
          id={`notice-body-${applicationId}`}
          rows={6}
          maxLength={APPLICATION_NOTICE_BODY_MAX_LENGTH}
          value={body}
          disabled={pending}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            '인플루언서 지원내역 상세에 그대로 보입니다.\n회신이 필요하면 1:1 문의로 답해달라고 적어주세요.'
          }
        />
        <p className="text-muted-foreground text-right text-xs">
          {body.length} / {APPLICATION_NOTICE_BODY_MAX_LENGTH}
        </p>
      </div>

      {/* 발송은 되돌릴 수 없으므로 확인을 한 번 받는다 — 회수해도 알림톡은 이미 나간다. */}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm" className="self-start" disabled={pending || !filled}>
            {pending ? '전달 중…' : '안내 보내기'}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이 안내를 보내시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              인플루언서에게 알림톡이 즉시 발송되고, 발송된 문구는 되돌릴 수 없습니다. 안내를
              회수하면 지원내역에서만 사라집니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={send}>보내기</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

// 보낸 안내 기록. 회수된 건까지 남긴다 — 무엇을 보냈다가 거두었는지가 운영 기록이고,
// 인플루언서 화면에서는 이미 사라져 있다.
function SentNoticesSection({
  notices,
  canRetract,
  onRetracted,
}: {
  notices: AdminApplicationNoticeEntry[];
  canRetract: boolean;
  onRetracted: (noticeId: string) => void;
}) {
  const [pending, startTransition] = useTransition();

  const retract = (noticeId: string) => {
    startTransition(async () => {
      const result = await deleteApplicationNoticeAction({ noticeId });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      onRetracted(noticeId);
      toast.success('안내를 회수했습니다.');
    });
  };

  return (
    <Section
      title="보낸 안내"
      badge={notices.length > 0 ? <Badge variant="outline">{notices.length}건</Badge> : undefined}
    >
      {notices.length === 0 ? (
        <p className="text-muted-foreground text-sm">아직 보낸 안내가 없습니다.</p>
      ) : (
        <ul className="divide-y">
          {notices.map((n) => (
            <li key={n.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'text-sm font-medium',
                      n.retracted && 'text-muted-foreground line-through',
                    )}
                  >
                    {n.title}
                  </span>
                  {n.retracted && <Badge variant="outline">회수됨</Badge>}
                  {/* 알림톡이 나갔는지는 운영자만 아는 값이다 — 나가지 않았으면
                      (심사 전이거나 발송 실패) 별도로 연락해야 한다. */}
                  {!n.alimtalkSentAt && <Badge variant="outline">알림톡 미발송</Badge>}
                </div>
                <p className="text-sm whitespace-pre-wrap">{n.body}</p>
                <p className="text-muted-foreground text-xs">
                  {formatKstDateTime(n.at)}
                  {n.actorName && ` · ${n.actorName}`}
                </p>
              </div>
              {canRetract && !n.retracted && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0"
                      disabled={pending}
                      aria-label="안내 회수"
                    >
                      <Trash2 className="text-destructive h-4 w-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>이 안내를 회수하시겠습니까?</AlertDialogTitle>
                      <AlertDialogDescription>
                        인플루언서 지원내역에서 사라집니다. 이미 발송된 알림톡은 되돌릴 수 없으니,
                        잘못 보낸 내용이라면 새 안내로 정정해 주세요.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>취소</AlertDialogCancel>
                      <AlertDialogAction onClick={() => retract(n.id)}>회수</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// 라벨-값 한 짝. 라벨과 값은 **붙어 있어야** 한 짝으로 읽힌다 — 짝 안의 간격이
// 짝 사이 간격(DetailGrid의 gap-y-4)만큼 벌어져 있으면 격자가 그냥 줄 나열이 된다.
function DetailItem({
  label,
  value,
  mapLink = false,
}: {
  label: string;
  value: string;
  // 추가 질문 「구글맵 링크」의 답. 글자는 그대로 두고 구글맵 주소만 눌러서 열게 한다.
  mapLink?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-muted-foreground text-xs font-normal">{label}</Label>
      {/* 추가 질문의 「여러 줄 텍스트」 답변이 들어올 수 있어 줄바꿈을 살린다. */}
      <p className="text-sm break-words whitespace-pre-wrap">
        {mapLink ? <MapLinkText text={value} /> : value}
      </p>
    </div>
  );
}

// 제출된 후기 블록. 다이얼로그 본문에서 떼어낸 이유는 **키워드 검사 훅이 여기 있어야
// 하기 때문**이다 — 링크 수를 알아야 하는데 returnContent가 없을 수도 있어, 본문에
// 두면 조건부 훅이 된다. 블록이 길기도 하다.
function ReturnContentReviewSection({
  applicationId,
  returnContent,
  contentDueAt,
  reviewable,
  onReviewed,
}: {
  applicationId: string;
  returnContent: ReturnContent;
  // 마감 instant(ISO). 이 제출이 기한 뒤에 들어왔는지 판정하는 데만 쓴다.
  contentDueAt?: string;
  reviewable: boolean;
  onReviewed: () => void;
}) {
  const { states: keywordStates, recheck: recheckKeywords } = useReviewKeywordChecks(
    applicationId,
    returnContent.links.length,
  );
  const unreportedBanners = returnContent.links.filter((l) => !l.bannerInserted).length;
  // 마감 뒤에 들어온 제출임을 검수자에게 알린다 — 제출 폼이 기한 후에도 열려
  // 있으므로(2026-08-24 결정) 화면에 표시하지 않으면 늦은 건인지 알 수 없다.
  // 불이익은 자동으로 붙지 않는다: 판단·매너 온도 조정은 사람이 한다.
  const late = isLateReturnSubmission(returnContent.submittedAt, contentDueAt);

  // 바깥 테두리를 두지 않는다 — TabStack의 구분선이 이미 칸을 나누므로 카드로
  // 감싸면 선이 두 줄로 겹치고, 안의 링크 카드까지 테두리가 3중이 된다.
  return (
    <Section
      title="제출된 후기"
      badge={
        <>
          {/* 재제출 건임을 먼저 알린다 — 검수자는 "처음 보는 건인가, 고쳐 온
              건인가"에 따라 볼 곳이 다르다. */}
          {returnContent.attempt > 1 && (
            <Badge variant="outline">{returnContent.attempt}차 제출 (재제출)</Badge>
          )}
          {late && <Badge variant="destructive">기한 경과 제출</Badge>}
          {/* 검수 대기 중 제출자가 직접 고친 건이다. 수정 전 내용은 남지 않으므로
              (2026-11-20 운영 결정) 언제 마지막으로 바뀌었는지만 알린다. 창을 열어 둔
              사이 바뀐 경우는 이 뱃지로 알 수 없으므로 검수 액션이 submittedAt 대조로
              판정을 거절한다(reviewReturnContentAction). */}
          {returnContent.editedAt && (
            <Badge variant="outline">제출자 수정 {formatKstDateTime(returnContent.editedAt)}</Badge>
          )}
        </>
      }
      action={<ReturnContentStatusBadge status={returnContent.status} />}
    >
      {/* 배너 미신고가 섞여 있으면 카드를 다 훑기 전에 알린다 — 링크가
          10건까지 올 수 있어 아래로 내려가야 보이면 놓친다. */}
      {unreportedBanners > 0 && returnContent.links.length > 1 && (
        <div className="text-destructive flex items-center gap-2 text-sm">
          <AlertCircle className="h-4 w-4 shrink-0" />
          배너 미신고 {unreportedBanners}건 — 본문 표기 확인 필요
        </div>
      )}

      {/* 링크마다 카드 하나. 각 글의 제목을 **지금 다시** 조회해 필수 키워드를
          대조한다 — 제출 시점에 인플루언서가 본 결과를 믿지 않는다(그 뒤 제목이
          바뀌었을 수 있다). 키워드가 없는 캠페인이면 그 블록만 렌더되지 않는다. */}
      {returnContent.links.map((link, i) => (
        <ReturnLinkReviewCard
          key={link.url}
          applicationId={applicationId}
          link={link}
          index={i}
          total={returnContent.links.length}
          keywordSlot={
            <ReviewKeywordCheck
              state={keywordStates[i] ?? { phase: 'checking' }}
              onRecheck={() => recheckKeywords(i)}
            />
          }
        />
      ))}

      {/* 제출 서류(기자단만). 비공개 버킷이라 누를 때 서명 URL을 새로 발급해
          새 탭으로 연다 — 신분증·통장 사본이라 미리보기를 그리지 않는다. */}
      {returnContent.documents.length > 0 && (
        <SubGroup title="제출 서류">
          <ReturnDocumentList applicationId={applicationId} documents={returnContent.documents} />
        </SubGroup>
      )}

      {/* 체험 사진·영상(체험단 계열만). **isPaidArticle 게이팅 안에 두지 않는다** —
          위 제출 서류는 기자단만이지만 이쪽은 정반대로 체험단만이다. 서류와 달리
          썸네일로 펼치는 이유는 훑어보는 자료이기 때문이고(한 건씩 열면 검수가 안
          된다), 그래서 서명 URL도 건당이 아니라 일괄로 받는다. */}
      {returnContent.media.length > 0 && (
        <SubGroup title="체험 사진·영상">
          <ReturnMediaGrid applicationId={applicationId} items={returnContent.media} />
        </SubGroup>
      )}
      {returnContent.status !== 'submitted' && returnContent.reviewNote && (
        <SubGroup title="검수 메모">
          <p className="bg-muted rounded p-2.5 text-sm whitespace-pre-wrap">
            {returnContent.reviewNote}
          </p>
        </SubGroup>
      )}
      {/* 이전 시도와 무엇이 달라졌는지, 지난번에 내가 뭐라고 반려했는지를
          검수 폼 바로 위에서 확인할 수 있게 둔다. */}
      <ReturnSubmissionHistory applicationId={applicationId} history={returnContent.history} />
      {reviewable && (
        <ReturnContentReviewForm
          applicationId={applicationId}
          submittedAt={returnContent.submittedAt}
          onReviewed={onReviewed}
        />
      )}
    </Section>
  );
}

// 확정 시 받은 정보. **관리자만 본다.**
//
// 관리자 대행 확정은 필수 검사를 건너뛰므로 값이 비어 있을 수 있고, 그걸 여기서 채운다
// (전화로 받아 적는 게 실제 운영이라 서버도 부분 저장을 허용한다). 파일도 여기서 올릴 수
// 있고, 올린 파일은 **지원자 폴더**로 들어간다(uploadApplicationAttachmentAction).
//
// 색은 중립 테두리를 쓴다 — amber는 이 화면에서 「이용 정보 관리」의 정체성이라
// 박스가 둘이 되면 무엇이 긴급한지 구분이 사라진다.
function ConfirmationInfoSection({
  applicationId,
  fields,
  answers,
  missing,
  views,
  editable,
  reviewable,
  reviewStatus,
  reviewNote,
  answersAt,
  campaignType,
  changeHistory,
  onSaved,
}: {
  applicationId: string;
  fields: ExtraApplicationField[];
  answers: ExtraApplicationAnswer[];
  // 미기재 필수 항목. 호출부가 계산해 넘긴다 — 같은 값으로 탭 트리거의 표시점도
  // 켜기 때문에, 여기서 따로 세면 두 판정이 갈릴 수 있다.
  missing: ExtraApplicationField[];
  views: ExtraApplicationAnswerView[];
  editable: boolean;
  // 확정정보 검토 단계라 승인/재제출 요청 폼을 띄울지. 값 표시·수정과 검토를 한
  // 섹션에 두는 이유: 검토자는 값을 보면서 판단하는데, 폼이 다른 카드에 있으면
  // 무엇을 보고 무엇을 승인하는지가 갈린다(리턴 콘텐츠 검수와 같은 배치).
  reviewable: boolean;
  reviewStatus?: ConfirmationReviewStatus;
  reviewNote?: string;
  // 표시 중인 답변의 버전 — 검토 판정에 그대로 실어 보낸다(ConfirmationReviewForm).
  answersAt: string | null;
  // 승인 후 착지 상태를 토스트에 그대로 쓴다 — 기자단은 「참여 확정」이 아니라
  // 「리턴 대기」로 간다.
  campaignType: CampaignType;
  // 제출·검토 기록을 도출할 원장. 확정 정보에 관한 줄만 걸러 쓴다.
  changeHistory: ApplicationChangeEntry[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<ExtraAnswerDrafts>(() => extraAnswerDrafts(fields, answers));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // 여기는 값 비교 대신 **편집 모드가 열려 있는지**로 본다 — 초안(drafts)은 파일까지
  // 담는 중첩 구조라 원본과 비교하는 코드가 길고, 「수정」을 누른 것 자체가 이미
  // 뭔가 고칠 작정이라는 뜻이다. 헛되묻는 쪽이 날려먹는 쪽보다 낫다.
  useUnsavedChanges('confirmation-info', editing);

  const save = () => {
    setError(null);
    startTransition(async () => {
      const result = await updateApplicationConfirmationAnswersAction({
        applicationId,
        confirmationAnswers: toExtraApplicationAnswers(fields, drafts),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('확정 정보를 저장했습니다.');
      setEditing(false);
      onSaved();
    });
  };

  return (
    <Section
      title="확정 정보"
      // 대행 확정 건은 필수가 비어 있다 — 관리자가 찾아 채울 수 있게 개수를 띄운다.
      // 재제출을 요청해 둔 건은 상태 뱃지가 계속 「확정정보 검토중」이라, 인플루언서
      // 응답을 기다리는 중이라는 사실이 이 뱃지에만 남는다.
      badge={
        missing.length > 0 ? (
          <Badge variant="destructive">미기재 {missing.length}</Badge>
        ) : (
          reviewStatus === 'rejected' && <Badge variant="destructive">재제출 요청됨</Badge>
        )
      }
      action={
        editable &&
        !editing && (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            {missing.length > 0 ? '입력' : '수정'}
          </Button>
        )
      }
    >
      {editing ? (
        <div className="space-y-3">
          {/* 어드민 화면은 한국어 전용 — 지원자 뷰의 라벨 해석과 같은 규약. */}
          <ExtraAnswerFields
            fields={fields}
            drafts={drafts}
            onChange={(next) => {
              setDrafts(next);
              setError(null);
            }}
            locale={DEFAULT_LOCALE}
            disabled={pending}
            idPrefix="admin-confirm"
            applicationId={applicationId}
          />
          {error && <p className="text-destructive text-sm">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => {
                setDrafts(extraAnswerDrafts(fields, answers));
                setError(null);
                setEditing(false);
              }}
            >
              취소
            </Button>
            <Button type="button" size="sm" onClick={save} disabled={pending}>
              {pending ? '저장 중...' : '저장'}
            </Button>
          </div>
        </div>
      ) : (
        <DetailGrid>
          {views.map((a) =>
            a.files?.length ? (
              <SubGroup key={a.fieldId} title={a.required ? `${a.label} *` : a.label}>
                <AttachmentLinkList
                  applicationId={applicationId}
                  items={a.files}
                  labelOf={() => '첨부'}
                  createUrl={createApplicationAttachmentUrlAction}
                />
              </SubGroup>
            ) : (
              <DetailItem
                key={a.fieldId}
                label={a.required ? `${a.label} *` : a.label}
                value={a.value || '—'}
                mapLink={a.kind === 'map_link'}
              />
            ),
          )}
        </DetailGrid>
      )}
      {/* 제출·검토 기록. 검토 폼 **위**에 둔다 — 이전에 무엇을 요청했고 그 뒤로
          무엇이 바뀌었는지를 보고 나서 판정하는 순서다. */}
      {!editing && (
        <ConfirmationHistory entries={changeHistory} fields={fields} locale={DEFAULT_LOCALE} />
      )}
      {/* 값을 고치는 중에는 판정 폼을 감춘다 — 저장하지 않은 편집본을 보면서
          승인을 누르면 화면과 저장된 값이 다른 채로 확정된다. */}
      {reviewable && !editing && (
        <ConfirmationReviewForm
          applicationId={applicationId}
          campaignType={campaignType}
          priorNote={reviewStatus === 'rejected' ? reviewNote : undefined}
          answersAt={answersAt}
          onReviewed={onSaved}
        />
      )}
    </Section>
  );
}

// 확정정보 승인 / 재제출 요청. 리턴 콘텐츠 검수 폼(ReturnContentReviewForm)과 같은
// 모양이되 결과가 다르다 — 재제출 요청은 상태를 되돌리지 않고 하위 상태만 바꾼다.
function ConfirmationReviewForm({
  applicationId,
  campaignType,
  // 직전 회차의 재제출 사유. 인플루언서가 아직 다시 내지 않았다는 뜻이라, 무엇을
  // 요청해 뒀는지 보여야 같은 말을 두 번 적지 않는다.
  priorNote,
  // 지금 화면에 보이는 답변의 버전. 서버가 이 값으로 "본 것에만 판정"을 확인한다.
  answersAt,
  onReviewed,
}: {
  applicationId: string;
  campaignType: CampaignType;
  priorNote?: string;
  answersAt: string | null;
  onReviewed: () => void;
}) {
  const [reviewNote, setReviewNote] = useState('');
  const [pending, startTransition] = useTransition();

  const dispatch = (decision: 'approve' | 'reject') => {
    // 서버도 같은 검사를 한다 — 여기서 먼저 막는 것은 왕복을 아끼기 위해서다.
    if (decision === 'reject' && !reviewNote.trim()) {
      toast.error('재제출 사유를 입력해주세요.');
      return;
    }
    startTransition(async () => {
      const result = await reviewConfirmationAnswersAction({
        applicationId,
        decision,
        reviewNote: reviewNote.trim() || undefined,
        expectedAnswersAt: answersAt,
      });
      if (!result.ok) {
        toast.error(result.error);
        // 열린 창은 옛 답변을 들고 있으므로 닫는다 — 다시 열면 새 내용을 읽는다.
        if (result.stale) onReviewed();
        return;
      }
      if (decision === 'approve') {
        toast.success('확정 정보를 승인했습니다.', {
          description: isPaidArticle(campaignType)
            ? '신청이 리턴 대기로 넘어갑니다.'
            : '참여가 확정됩니다.',
        });
      } else {
        toast.info('재제출을 요청했습니다.', {
          description: '인플루언서에게 사유와 알림톡이 발송됩니다.',
        });
      }
      onReviewed();
    });
  };

  return (
    <div className="space-y-3 border-t pt-5">
      {priorNote && (
        <div className="bg-muted rounded p-3 text-sm">
          <div className="text-muted-foreground mb-1">요청해 둔 재제출 사유</div>
          <div className="whitespace-pre-wrap">{priorNote}</div>
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor={`confirmation-review-note-${applicationId}`}>
          검토 메모 (재제출 요청 시 필수)
        </Label>
        <Textarea
          id={`confirmation-review-note-${applicationId}`}
          value={reviewNote}
          onChange={(e) => setReviewNote(e.target.value)}
          placeholder="예) 배송지 주소에 상세주소(동·호수)가 빠져 있습니다. 수령 가능한 전체 주소로 다시 입력해주세요."
          rows={3}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => dispatch('reject')}
          className="flex-1"
        >
          <XCircle className="mr-2 h-4 w-4" />
          재제출 요청
        </Button>
        <Button disabled={pending} onClick={() => dispatch('approve')} className="flex-1">
          <CheckCircle className="mr-2 h-4 w-4" />
          승인
        </Button>
      </div>
    </div>
  );
}
