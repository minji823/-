import type { AlimtalkCampaignTypeLabel } from '@/lib/domain';

// Demo build: KakaoTalk notification (alimtalk) delivery is removed. Every
// sender keeps its original signature so call sites stay unchanged, and
// reports "skipped" without contacting any external service.

export type AligoSendResult = { ok: true; skipped?: boolean } | { ok: false; error: string };

const SKIPPED: AligoSendResult = { ok: true, skipped: true };

// Phone verification codes cannot be delivered in the demo, so signup by phone
// verification is unavailable. Visitors sign in with the demo accounts instead.
export async function sendOtpAlimtalk(
  _receiverPhone: string,
  _code: string,
): Promise<AligoSendResult> {
  return { ok: false, error: '데모 사이트에서는 휴대폰 인증번호를 발송하지 않습니다.' };
}

export interface CampaignSelectedAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  contactPhone: string;
  visitDateTime: string;
  numAdults: number;
  numChildren: number;
  applicationId: string;
  campaignId: string;
}

export interface PaidArticleSelectedAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  contactPhone: string;
  feeText: string;
  publishDate: string;
  applicationId: string;
  campaignId: string;
}

export interface ReturnDeadlineAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  daysLeftText: string;
  dueDateText: string;
  applicationId: string;
}

export interface ScheduleChangedAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  campaignTypeLabel: AlimtalkCampaignTypeLabel;
  confirmedDateTime: string;
  applicationId: string;
}

export interface ScheduleRejectedAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  campaignTypeLabel: AlimtalkCampaignTypeLabel;
  requestedDateTime: string;
  reason: string;
}

export interface UnavailableNoticeAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  campaignTypeLabel: AlimtalkCampaignTypeLabel;
  visitDateTime: string;
  reason: string;
}

export interface CancellationAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  campaignTypeLabel: AlimtalkCampaignTypeLabel;
  visitDateTime: string;
  reason: string;
}

export interface ConfirmationApprovedAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  campaignTypeLabel: AlimtalkCampaignTypeLabel;
  scheduledDateTime: string;
  applicationId: string;
}

export interface InquiryReplyAlimtalkParams {
  receiverPhone: string;
  inquirerName: string;
  inquiryTitle: string;
  inquiryId: string;
}

export interface UsageInfoAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  applicationId: string;
}

export interface ContentAssetAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  applicationId: string;
}

export interface ConfirmationResubmitAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  reason: string;
  applicationId: string;
}

export interface ApplicationNoticeAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  noticeTitle: string;
  applicationId: string;
}

export interface ReturnApprovedAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  campaignTypeLabel: AlimtalkCampaignTypeLabel;
  applicationId: string;
}

export interface ReturnRejectedAlimtalkParams {
  receiverPhone: string;
  influencerName: string;
  campaignTitle: string;
  reason: string;
  dueDateText: string;
  applicationId: string;
}

export async function sendCampaignSelectedAlimtalk(
  _p: CampaignSelectedAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendPaidArticleSelectedAlimtalk(
  _p: PaidArticleSelectedAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendReturnDeadlineAlimtalk(
  _p: ReturnDeadlineAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendScheduleChangedAlimtalk(
  _p: ScheduleChangedAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendScheduleChangeRejectedAlimtalk(
  _p: ScheduleRejectedAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendUnavailableNoticeAlimtalk(
  _p: UnavailableNoticeAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendCancellationAlimtalk(
  _p: CancellationAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendConfirmationApprovedAlimtalk(
  _p: ConfirmationApprovedAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendInquiryReplyAlimtalk(
  _p: InquiryReplyAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendUsageInfoAlimtalk(_p: UsageInfoAlimtalkParams): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendContentAssetAlimtalk(
  _p: ContentAssetAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendConfirmationResubmitAlimtalk(
  _p: ConfirmationResubmitAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendApplicationNoticeAlimtalk(
  _p: ApplicationNoticeAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendReturnApprovedAlimtalk(
  _p: ReturnApprovedAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}

export async function sendReturnRejectedAlimtalk(
  _p: ReturnRejectedAlimtalkParams,
): Promise<AligoSendResult> {
  return SKIPPED;
}
