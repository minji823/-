import type { Application } from './application';
import type { ApplicationChangeEntry, ApplicationChangeType } from './application-change';
import type {
  ExtraApplicationAnswer,
  ExtraApplicationAnswerView,
  ExtraApplicationField,
} from './application-extra-field';
import type { AdminApplicationNoticeEntry, ApplicationNoticeSummary } from './application-notice';
import type { Campaign, CampaignType, PaidArticleKind } from './campaign';
import type { Influencer } from './influencer';
import type { MannerScore } from './manner-score';
import type { ReservationMessageEntry, ReservationState } from './reservation';
import type { ReturnContent } from './return-content';
import type { VisitWindow } from './visit-window';

// Reviewer-facing view of an application — used by admin (any campaign) and
// by brand (own campaigns only). Includes influencer details and manner score.
// Build via toApplicantReviewView — never construct ad-hoc for influencer-facing
// responses, since this view exposes admin-only fields.
// 블랙리스트 등록/해제 이력 한 건(관리자 변경 기록). admin/brand 리뷰어 뷰에만.
export interface BlacklistHistoryEntry {
  action: 'add' | 'remove';
  reason: string | null;
  at: string; // ISO 8601
  actorName: string;
}

// 같은 지원자가 **같은 캠페인에** 이 지원건보다 먼저 낸 지원건 한 건(재참여, 2026-12-09).
// 리턴 승인까지 끝난 참여 뒤에만 새 행이 생기므로 대개 completed·paid다. 리턴 콘텐츠는
// 글 링크만 싣는다 — 사진·서류는 서명 URL이 필요하고, 그 건 자체의 검수는 이미 끝났다.
export interface PriorParticipation {
  applicationId: string;
  appliedAt: string; // ISO 8601
  visitDate: string; // YYYY-MM-DD
  applicantTime?: string;
  status: Application['status'];
  returnLinks: string[];
}

export interface ApplicantReviewView {
  application: Application;
  // 같은 캠페인의 이전 참여(최신순). **관리자 전용** — 있으면 목록·상세에 「재참여」
  // 표시가 붙는다. 입점사 응답에는 싣지 않는다(요구사항상 입점사 화면은 제외).
  priorParticipations?: PriorParticipation[];
  influencer: Influencer;
  mannerScore: number;
  // 관리자 블랙리스트 등록 시에만 존재. mannerScore와 동일하게 admin/brand에만
  // 노출되고 인플루언서 본인 응답(PublicApplicationView)엔 절대 포함하지 않는다.
  blacklist?: { reason: string | null };
  // 블랙리스트 등록/해제 이력(최신순). 이력이 있을 때만.
  blacklistHistory?: BlacklistHistoryEntry[];
  // 이 지원건에 대한 운영자 메모. **관리자 전용** — mannerScore·blacklist와 같은 규약으로
  // PublicApplicationView엔 절대 싣지 않고, 입점사 화면에서도 그리지 않는다(내부 판단이
  // 적히는 자리라 확정 정보와 같은 기준). DB 쪽 컬럼 차단은 enable_rls.sql이 맡는다.
  adminMemo?: string;
  returnContent?: ReturnContent;
  // 업체 사정 이용일 조정 창이 이용 시간 입력을 띄울지 판단한다.
  collectsApplicantTime: boolean;
  // 캠페인이 정한 이용 가능 기간·불가일. 어드민 「이용일 변경」 달력이 범위를 걸고
  // 불가일을 회색으로 보여 준다 — 다만 관리자 경로는 불가일 선택을 **막지 않는다**
  // (협의 결과 반영 자리라서. §domain/visit-window의 enforceBlocked 주석).
  visitWindow: VisitWindow;
  // 캠페인 타입·기자단 종류. 상세 모달의 날짜 라벨·인원 표시(applicationFieldConfig)와
  // 요구 서류 판정(requiredReturnDocuments)이 이 두 값에 걸린다.
  campaignType: CampaignType;
  paidArticleKind?: PaidArticleKind;
  // 원고료 지급 여부(paysManuscriptFee) — 기자단, 그리고 원고료를 지급하는 체험단·PRO.
  // 지급 완료 단계·상태 라벨(제출 완료)·요구 서류가 이 값에 걸린다.
  paysFee: boolean;
  // 이 지원건의 변경 이력(최신순). 거절된 요청·취소·수정까지 전부.
  changeHistory: ApplicationChangeEntry[];
  // 이 지원건에 보낸 특이사항 안내(최신순). **회수된 건까지 포함**한다 — 무엇을 보냈다가
  // 거두었는지가 운영 기록이고, 보낸 쪽만 보는 값이다(인플루언서 뷰는 회수된 건을 뺀다).
  notices: AdminApplicationNoticeEntry[];
  // 캠페인이 정의한 추가 수집 필드의 답변. 정의 순서대로이고 **미응답 필드도 포함**한다
  // (value가 빈 문자열) — 관리자가 "안 적었다"를 알아야 한다. 라벨·값은 한국어로
  // 해석돼 있다(어드민 화면은 한국어 전용).
  extraAnswers: ExtraApplicationAnswerView[];
  // 확정 시점에 받은 정보. 같은 규약(정의 순서·미응답 포함·한국어 해석)이다.
  confirmationAnswers: ExtraApplicationAnswerView[];
  // 관리자가 여기서 값을 채워 넣으므로 정의와 원본 답변이 함께 필요하다 —
  // 대행 확정 건은 필수가 비어 있는 채로 넘어온다.
  confirmationFields: ExtraApplicationField[];
  rawConfirmationAnswers: ExtraApplicationAnswer[];
  // Lark 예약 요청 상태와 보낸 카드 원장(최신순). **관리자 전용** — adminMemo와 같은
  // 규약으로 입점사 응답에는 싣지 않는다(예약 담당자·특이사항은 운영팀 내부 기록이다).
  reservation?: ReservationState;
  reservationHistory?: ReservationMessageEntry[];
}

export function toApplicantReviewView(args: {
  application: Application;
  priorParticipations?: PriorParticipation[];
  influencer: Influencer;
  mannerScore: MannerScore;
  blacklist?: { reason: string | null };
  blacklistHistory?: BlacklistHistoryEntry[];
  adminMemo?: string;
  returnContent?: ReturnContent;
  collectsApplicantTime: boolean;
  visitWindow: VisitWindow;
  campaignType: CampaignType;
  paidArticleKind?: PaidArticleKind;
  paysFee: boolean;
  changeHistory: ApplicationChangeEntry[];
  notices: AdminApplicationNoticeEntry[];
  extraAnswers: ExtraApplicationAnswerView[];
  confirmationAnswers: ExtraApplicationAnswerView[];
  confirmationFields: ExtraApplicationField[];
  rawConfirmationAnswers: ExtraApplicationAnswer[];
  reservation?: ReservationState;
  reservationHistory?: ReservationMessageEntry[];
}): ApplicantReviewView {
  return {
    application: args.application,
    priorParticipations: args.priorParticipations,
    influencer: args.influencer,
    mannerScore: args.mannerScore.score,
    blacklist: args.blacklist,
    blacklistHistory: args.blacklistHistory,
    adminMemo: args.adminMemo,
    returnContent: args.returnContent,
    collectsApplicantTime: args.collectsApplicantTime,
    visitWindow: args.visitWindow,
    campaignType: args.campaignType,
    paidArticleKind: args.paidArticleKind,
    paysFee: args.paysFee,
    changeHistory: args.changeHistory,
    notices: args.notices,
    extraAnswers: args.extraAnswers,
    confirmationAnswers: args.confirmationAnswers,
    confirmationFields: args.confirmationFields,
    rawConfirmationAnswers: args.rawConfirmationAnswers,
    reservation: args.reservation,
    reservationHistory: args.reservationHistory,
  };
}

// Influencer-facing view of their own application.
// Excludes manner score and any other admin/brand-only fields.
export interface PublicApplicationView {
  application: Application;
  campaign: Pick<
    Campaign,
    | 'id'
    | 'title'
    | 'campaignType'
    // 원고료 지급 여부(paysManuscriptFee) — 목록의 상태 뱃지가 「제출 완료」로 읽힌다.
    | 'paidArticleFee'
    | 'city'
    | 'theme'
    | 'isAlwaysOpen'
    | 'applicationEndAt'
    // 마이페이지 수정 창이 이용 시간 입력을 띄울지 판단한다.
    | 'collectsApplicantTime'
    // 수정·일정 변경 창의 달력이 신청 폼과 같은 제약을 건다.
    | 'visitWindow'
    // 수정 창의 인원 셀렉트가 신청 폼과 같은 제약을 건다(기준인원 · 초과 인원 예약처).
    | 'baseHeadcount'
    | 'storeUrl'
    // 검토 대기 단계의 수정 창이 추가 질문을 다시 그리려면 정의가 필요하다.
    | 'extraApplicationFields'
    // 확정 창·확정 정보 수정 창이 그릴 정의.
    | 'extraConfirmationFields'
  >;
  returnContent?: ReturnContent;
  changeSummary: ApplicationChangeSummary;
  // 이 지원건에 온 운영팀 안내 요약(없으면 undefined). 카드는 건수와 최신 한 건의
  // 제목·시각까지만 그리고 본문은 상세에서 읽는다 — usageFiles·contentAssetUrls를
  // 목록 DTO에서 뺀 것과 같은 규약이다.
  noticeSummary?: ApplicationNoticeSummary;
  // 본인이 입력한 추가 답변. 정의 순서대로, 미응답 포함(value가 빈 문자열).
  // 라벨·값은 활성 로케일로 해석돼 있다 — **표시 전용**이다.
  extraAnswers: ExtraApplicationAnswerView[];
  // 같은 답변의 **원본**. 검토 대기 단계의 수정 창이 초안을 복원하는 데 쓴다 —
  // 해석된 문자열로는 select의 optionIndex나 기간의 시작/끝을 되돌릴 수 없다.
  rawExtraAnswers: ExtraApplicationAnswer[];
  // 확정 시점에 받은 정보. 확정 전에는 빈 배열이다.
  confirmationAnswers: ExtraApplicationAnswerView[];
  rawConfirmationAnswers: ExtraApplicationAnswer[];
}

// 변경 이력을 인플루언서 화면이 필요한 만큼만 요약한 것. 관리자 메모·처리자
// 이름 같은 원장의 나머지 필드는 절대 싣지 않는다.
export interface ApplicationChangeSummary {
  // 마지막 변경 종류 — 같은 `취소` 상태라도 어느 단계에서 왜 취소됐는지를
  // 카드에서 구분해 보여주기 위한 것.
  latestType?: ApplicationChangeType;
  // 마지막 변경이 불이익 면제 취소였는지(업체 사정).
  penaltyWaived: boolean;
  // 승인 대기 중인 일정 변경 요청. 있으면 추가 요청을 받지 않고 진행 상황을 띄운다.
  pendingScheduleChange?: { visitDate: string; applicantTime?: string };
  // 승인된 일정 변경 횟수 — "캠페인당 1회" 판정 근거.
  approvedScheduleChanges: number;
  // 카드·상세에 띄울 최근 처리 결과. 이력의 **가장 최근 한 건**에서만 만들므로,
  // 새 요청이 들어오면 이전 안내는 자연히 사라진다.
  latestOutcome?: ApplicationChangeOutcome;
}

// 인플루언서에게 보여줄 최근 처리 결과. 거절 사유처럼 본인에게 전달해야 하는
// 값만 담는다 — 관리자 메모·처리자 이름은 절대 싣지 않는다.
export type ApplicationChangeOutcome =
  | { kind: 'schedule_rejected'; requestedVisitDate?: string; reason: string }
  // 요청한 날짜와 확정된 날짜가 다르면 협의로 조정된 것이다.
  | { kind: 'schedule_approved'; confirmedVisitDate: string; requestedVisitDate?: string }
  | { kind: 'schedule_adjusted'; confirmedVisitDate: string }
  | { kind: 'unavailable_notice'; reason: string };

export function toPublicApplicationView(args: {
  application: Application;
  campaign: Campaign;
  returnContent?: ReturnContent;
  changeSummary: ApplicationChangeSummary;
  noticeSummary?: ApplicationNoticeSummary;
  // 활성 로케일로 이미 해석된 답변. 해석은 호출부(me.ts)가 한다 — domain 레이어는
  // i18n을 런타임 import하지 않는다.
  extraAnswers: ExtraApplicationAnswerView[];
  rawExtraAnswers: ExtraApplicationAnswer[];
  confirmationAnswers: ExtraApplicationAnswerView[];
  rawConfirmationAnswers: ExtraApplicationAnswer[];
}): PublicApplicationView {
  return {
    application: args.application,
    campaign: {
      id: args.campaign.id,
      title: args.campaign.title,
      campaignType: args.campaign.campaignType,
      paidArticleFee: args.campaign.paidArticleFee,
      city: args.campaign.city,
      theme: args.campaign.theme,
      isAlwaysOpen: args.campaign.isAlwaysOpen,
      applicationEndAt: args.campaign.applicationEndAt,
      collectsApplicantTime: args.campaign.collectsApplicantTime,
      visitWindow: args.campaign.visitWindow,
      baseHeadcount: args.campaign.baseHeadcount,
      storeUrl: args.campaign.storeUrl,
      extraApplicationFields: args.campaign.extraApplicationFields,
      extraConfirmationFields: args.campaign.extraConfirmationFields,
    },
    returnContent: args.returnContent,
    changeSummary: args.changeSummary,
    noticeSummary: args.noticeSummary,
    extraAnswers: args.extraAnswers,
    rawExtraAnswers: args.rawExtraAnswers,
    confirmationAnswers: args.confirmationAnswers,
    rawConfirmationAnswers: args.rawConfirmationAnswers,
  };
}
