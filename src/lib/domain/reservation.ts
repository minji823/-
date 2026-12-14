// 캠페인 예약 요청 — 참여 확정 건을 운영자가 검수한 뒤 예약 담당자에게 예약을 맡기고,
// 운영팀 예약 현황 시트(구글 시트 「협찬_캠페인허브」)에 기록하는 흐름(2026-11-19 요청,
// 11-20 시트 연동 추가). 예약은 Lark Base 「캠페인허브_예약요청」 레코드로 맡기고, 채널
// 알림은 Base 자동화가 보낸다(2026-11-30 — 그 전에는 Lark 앱이 운영방에 카드를 보냈다).
//
// 아래 주석의 「카드」는 원장(ReservationMessage) 한 줄 — 요청·변경·취소 한 건을 말한다.
// 「보낸다」는 그 건을 레코드에 반영한다는 뜻이다.
//
// 이 파일은 **판정만** 한다(어느 건에 [검수 완료]·[다시 보내기]를 그릴지, 변경·취소를
// 자동으로 보낼지). 원장 처리는 src/lib/reservation-request.ts, 레코드 쓰기는
// src/lib/reservation-lark-record.ts, 시트 쓰기는 src/lib/reservation-sheet.ts가 맡는다.

import type { ApplicationStatus } from './application';
import type { CampaignType, Theme } from './campaign';

// 예약 담당자 — 어드민 「예약 담당자」 메뉴가 관리한다(DB ReservationManager). 캠페인 폼
// 셀렉트와 담당자 관리 화면이 쓰는 모양이다. open_id는 서버에서만 쓴다.
export interface ReservationManagerOption {
  id: string;
  name: string;
  // 담당 영역 메모(예: 「숙소」). 셀렉트에서 이름 옆에 붙는다.
  area?: string;
  active: boolean;
}

// 캠페인 폼 셀렉트에서 「예약 요청 안 함」을 고르는 값. 담당자 id(uuid)와 겹치지 않는다.
export const RESERVATION_OPT_OUT_VALUE = 'none';
export const RESERVATION_OPT_OUT_LABEL = '예약 요청 안 함';

// ── 예약 현황 시트 카테고리 ──────────────────────────────────────────────────
// 시트 「카테고리」 칸의 드롭다운 값. 라벨이 곧 시트에 쓰는 글자이므로 시트 드롭다운과
// 글자까지 같아야 한다(다르면 셀에 경고 표시가 붙는다).
export type ReservationSheetCategory =
  | 'tour'
  | 'accommodation'
  | 'ticket'
  | 'vehicle'
  | 'food'
  | 'spa'
  | 'etc';

// 시트 드롭다운과 같은 순서.
export const RESERVATION_SHEET_CATEGORIES: readonly ReservationSheetCategory[] = [
  'tour',
  'accommodation',
  'ticket',
  'vehicle',
  'food',
  'spa',
  'etc',
] as const;

export const RESERVATION_SHEET_CATEGORY_LABEL: Record<ReservationSheetCategory, string> = {
  tour: '투어',
  accommodation: '숙소',
  ticket: '티켓',
  vehicle: '차량',
  food: '맛집',
  spa: '스파',
  etc: '기타',
};

// 테마에서 시트 카테고리가 하나로 정해지는 경우. 기존 캠페인 일괄 지정에만 쓴다 —
// 투어&티켓(투어/티켓이 갈린다)·쇼핑은 정해지지 않아 운영팀이 고른다.
export const RESERVATION_SHEET_CATEGORY_BY_THEME: Partial<Record<Theme, ReservationSheetCategory>> =
  {
    accommodation: 'accommodation',
    vehicle: 'vehicle',
    food: 'food',
    massage: 'spa',
  };

export type ReservationMessageKind = 'request' | 'change' | 'cancel';
export type ReservationMessageStatus = 'sent' | 'failed' | 'unassigned' | 'held' | 'voided';
export type ReservationSheetRowStatus = 'pending_insert' | 'synced' | 'pending_delete' | 'deleted';

export const RESERVATION_MESSAGE_KIND_LABEL: Record<ReservationMessageKind, string> = {
  request: '예약 요청',
  change: '예약 변경',
  cancel: '예약 취소',
};

// 특이사항 상한. Lark 카드 한 줄 항목이라 길게 받을 이유가 없다.
export const RESERVATION_NOTE_MAX_LENGTH = 500;
// 시트 칸 상한. 비정상 입력만 막는 값이다.
export const RESERVATION_ACTIVITY_NAME_MAX_LENGTH = 50;
export const RESERVATION_ITEM_NAME_MAX_LENGTH = 200;
// 예약 인원(성인·소아·유아) 선택 상한. 비정상 입력만 막는 값이다.
export const RESERVATION_HEADCOUNT_MAX = 20;

// 예약 요청 대상 캠페인 유형. 기자단(업장 방문 없음)·이벤트는 이번 범위 밖이다.
export const RESERVATION_CAMPAIGN_TYPES: readonly CampaignType[] = ['sponsorship', 'pro'] as const;

export function isReservationCampaignType(type: CampaignType): boolean {
  return RESERVATION_CAMPAIGN_TYPES.includes(type);
}

// 예약을 (다시) 맡길 수 있는 지원 상태. 리턴 대기까지 연다 — 리턴 대기가 된 뒤에도
// 예정일에 방문하지 못해 이용일을 옮기는 건이 있고(2026-11-17), 발송이 실패·미지정인
// 채로 넘어간 건도 나중에 보낼 수 있어야 한다(2026-11-20 운영팀 답변).
export const RESERVATION_REQUESTABLE_STATUSES: readonly ApplicationStatus[] = [
  'confirmed',
  'in_progress',
  'awaiting_return',
] as const;

// 일정이 바뀌면 「예약 변경」을 **자동으로** 보내는 상태. 리턴 대기는 운영자가 버튼으로
// 보낸다(held) — 이용을 마친 뒤의 기록 정정일 수도 있어 운영자가 판단한다.
export const RESERVATION_AUTO_CHANGE_STATUSES: readonly ApplicationStatus[] = [
  'confirmed',
  'in_progress',
] as const;

// 원장 한 줄을 판정에 필요한 만큼만 추린 모양. 서버·화면이 같이 쓴다.
export interface ReservationMessageEntry {
  id: string;
  kind: ReservationMessageKind;
  status: ReservationMessageStatus;
  managerId?: string;
  // 멘션한 담당자 이름(기록용 스냅샷).
  managerName?: string;
  note?: string;
  // 실패 사유(운영자 확인용). 개인정보를 담지 않는다.
  error?: string;
  sentAt?: string; // ISO
  attemptedAt: string; // ISO
  createdAt: string; // ISO
  actorName?: string;
}

// 예약 현황 시트 줄의 상태를 판정에 필요한 만큼만 추린 모양.
export interface ReservationSheetEntry {
  status: ReservationSheetRowStatus;
  error?: string;
  syncedAt?: string; // ISO
  // 시트 「예약완료」가 체크돼 있으면 처음 본 시각.
  completedAt?: string; // ISO
}

// Lark Base 「캠페인허브_예약요청」 레코드(예약 담당자가 보는 문서). 반영 결과는 원장
// (ReservationMessageEntry)이 가진다.
export interface ReservationLarkEntry {
  // 레코드 열기 링크. 처음 쓰기에 성공하면 생긴다.
  recordUrl?: string;
}

// 시트 줄이 살아 있다(쓰는 중이거나 쓰였다). 지우는 중·지운 줄은 예약이 취소된 것이다.
export function isSheetRowActive(sheet: ReservationSheetEntry | undefined): boolean {
  return sheet?.status === 'pending_insert' || sheet?.status === 'synced';
}

// 담당자가 지금 **살아 있는 예약**을 쥐고 있는가 — 예약 요청이 실제로 나갔고, 그 뒤로
// 취소 카드를 만든 적이 없다. 변경·취소 카드를 자동으로 보낼지가 이 값 하나에 걸린다.
//
// 취소 카드는 발송에 실패했어도 「만들었다」로 친다: 지원이 취소된 동안에는 [다시
// 보내기]로 마저 보내는 것이 맞다. 그 사이 취소가 철회되면 그 카드는 voided가 되어
// (reconcileReservationAfterRestore) 여기서 건너뛴다 — 담당자는 취소를 모르는 채
// 예약을 그대로 쥐고 있다. 요청이 실패·미지정인 채로 남아 있으면 담당자는 아무것도
// 받지 않았으므로 변경·취소를 보내지 않는다.
export function hasLiveReservation(
  entriesNewestFirst: readonly ReservationMessageEntry[],
): boolean {
  for (const e of entriesNewestFirst) {
    if (e.status === 'voided') continue;
    if (e.kind === 'cancel') return false;
    if (e.kind === 'request' && e.status === 'sent') return true;
  }
  return false;
}

// 가장 최근 예약 요청 행 — 다시 검수할 때 특이사항을 미리 채운다.
export function latestReservationRequest(
  entriesNewestFirst: readonly ReservationMessageEntry[],
): ReservationMessageEntry | undefined {
  return entriesNewestFirst.find((e) => e.kind === 'request' && e.status !== 'voided');
}

// [다시 보내기]가 보낼 카드. 마지막 카드가 보내지지 않은 채(실패·미지정·대기) 남아 있다.
// held는 운영자가 처음 보내는 것이라 버튼 문구가 다르다(「예약 변경 보내기」).
export interface ReservationResendPlan {
  messageId: string;
  kind: ReservationMessageKind;
  held: boolean;
}

export interface ReservationStateInput {
  campaignType: CampaignType;
  // 캠페인에 담당자가 지정돼 있다(false = 미지정).
  managerAssigned: boolean;
  // 캠페인이 「예약 요청 안 함」이다.
  optedOut: boolean;
  status: ApplicationStatus;
  reviewedAt?: string;
  entriesNewestFirst: readonly ReservationMessageEntry[];
  sheet?: ReservationSheetEntry;
  lark?: ReservationLarkEntry;
}

// 목록 행·상세가 그릴 예약 요청 상태. 그릴 것이 없으면 null.
export interface ReservationState {
  // [검수 완료] 버튼.
  reviewable: boolean;
  // 취소 철회 뒤 다시 검수하는 경우(시트 줄을 지운 적이 있다). 창이 지난 입력값을 채운다.
  rereview: boolean;
  // [검수 완료]가 예약 요청 카드를 보내는가. 「예약 요청 안 함」이거나 담당자가 이미
  // 예약을 쥐고 있으면(취소 카드가 나가기 전에 철회된 건) 시트에만 기록한다.
  reviewSendsRequest: boolean;
  // 마지막 카드(배지 근거). voided는 건너뛴다. 없으면 아직 보낸 적이 없다.
  latest?: ReservationMessageEntry;
  resend?: ReservationResendPlan;
  // 캠페인 담당자가 비어 있다 — 「예약 담당자 미지정」을 띄운다.
  managerMissing: boolean;
  // 캠페인이 「예약 요청 안 함」이다.
  optedOut: boolean;
  sheet?: ReservationSheetEntry;
  // Lark Base 레코드(예약 담당자 확인용). 레코드를 만든 적이 없으면 없다.
  lark?: ReservationLarkEntry;
  // 시트에서 「예약완료」가 체크돼 있다. 표시 전용 — 지원 상태는 바꾸지 않는다.
  completed: boolean;
}

const UNSENT_STATUSES: readonly ReservationMessageStatus[] = ['failed', 'unassigned', 'held'];

export function reservationState(input: ReservationStateInput): ReservationState | null {
  const inScope = isReservationCampaignType(input.campaignType);
  const latest = input.entriesNewestFirst.find((e) => e.status !== 'voided');
  const sheet = input.sheet;
  // 기록이 있으면 범위·담당자 설정과 무관하게 보여준다 — 보낸 뒤에 캠페인을 바꿨다고
  // 보낸 사실이 사라지면 안 된다.
  if (!inScope && !latest && !sheet) return null;

  const optedOut = input.optedOut;
  const requestable = RESERVATION_REQUESTABLE_STATUSES.includes(input.status);
  const sheetActive = isSheetRowActive(sheet);

  // 처음 검수는 참여 확정 건만. 다시 검수는 시트 줄을 지운(취소된) 뒤 건이 되살아났을 때.
  const firstReview = !sheet && !input.reviewedAt && input.status === 'confirmed';
  const rereview = Boolean(sheet) && !sheetActive && requestable;
  const reviewable = inScope && (firstReview || rereview);

  let resend: ReservationResendPlan | undefined;
  if (latest && UNSENT_STATUSES.includes(latest.status)) {
    // 요청 카드는 예약이 살아 있고(시트 줄이 있다) 아직 예약할 단계일 때만, 취소 카드는
    // 지원이 취소돼 있는 동안만 다시 보낸다. 변경 카드는 그 사실을 알리는 것이라 상태와
    // 무관하다.
    const sendable =
      latest.kind === 'request'
        ? requestable && sheetActive && !optedOut
        : latest.kind === 'cancel'
          ? input.status === 'cancelled'
          : true;
    if (sendable) {
      resend = { messageId: latest.id, kind: latest.kind, held: latest.status === 'held' };
    }
  }

  if (!reviewable && !latest && !sheet) return null;

  return {
    reviewable,
    rereview: reviewable && rereview,
    reviewSendsRequest: !optedOut && !hasLiveReservation(input.entriesNewestFirst),
    latest,
    resend,
    managerMissing: inScope && !optedOut && !input.managerAssigned,
    optedOut,
    sheet,
    lark: input.lark,
    completed: sheet?.status === 'synced' && Boolean(sheet.completedAt),
  };
}

// 배지 문구. 「예약 요청 완료」처럼 종류 + 결과로 읽힌다. 「기록」은 Lark 예약 문서에
// 레코드로 남긴 것을 말한다(채널 알림은 Base 자동화가 보낸다).
export function reservationBadgeLabel(entry: ReservationMessageEntry): string {
  if (entry.status === 'unassigned') return '예약 담당자 미지정';
  const kind = RESERVATION_MESSAGE_KIND_LABEL[entry.kind];
  if (entry.status === 'sent') return `${kind} 완료`;
  if (entry.status === 'held') return `${kind} 기록 대기`;
  if (entry.status === 'voided') return `${kind} 기록하지 않음`;
  return `${kind} 기록 실패`;
}

// 시트 줄 상태 배지. 정상(synced)은 따로 띄우지 않는다.
export function reservationSheetBadgeLabel(sheet: ReservationSheetEntry): string | null {
  if (sheet.status === 'pending_insert') return sheet.error ? '시트 기록 실패' : '시트 기록 대기';
  if (sheet.status === 'pending_delete') return sheet.error ? '시트 삭제 실패' : '시트 삭제 대기';
  return null;
}

// 예약 인원 — [검수 완료] 창에서 운영자가 확인한 값(시트 줄)이 있으면 그것, 없으면 신청
// 인원(유아 0). 시트와 예약 카드는 이 값을 쓴다.
export interface ReservationHeadcount {
  numAdults: number;
  numChildren: number;
  numInfants: number;
}

export function reservationHeadcount(
  applied: { numAdults: number; numChildren: number },
  reserved?: ReservationHeadcount | null,
): ReservationHeadcount {
  return reserved
    ? {
        numAdults: reserved.numAdults,
        numChildren: reserved.numChildren,
        numInfants: reserved.numInfants,
      }
    : { numAdults: applied.numAdults, numChildren: applied.numChildren, numInfants: 0 };
}

// 변경 카드의 전/후 스냅샷. 인원은 예약 인원(reservationHeadcount)이다.
export interface ReservationScheduleSnapshot {
  visitDate: string; // YYYY-MM-DD
  applicantTime?: string | null;
  numAdults: number;
  numChildren: number;
  numInfants: number;
}

// 원장 before/after(Json)에서 일정 스냅샷을 읽는다. 모양이 아니면 null.
export function parseReservationSnapshot(value: unknown): ReservationScheduleSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.visitDate !== 'string') return null;
  const count = (n: unknown) => (typeof n === 'number' ? n : 0);
  return {
    visitDate: v.visitDate,
    applicantTime: typeof v.applicantTime === 'string' ? v.applicantTime : null,
    numAdults: count(v.numAdults),
    numChildren: count(v.numChildren),
    numInfants: count(v.numInfants),
  };
}

// 누가 취소했나. 상태 전이(transitionApplicationAction)는 입점사도 부를 수 있어
// 관리자와 나눈다 — 담당자가 취소 경위를 물을 곳이 다르다. 취소 카드 원장의 after에
// { cancelledBy }로 담긴다.
export type ReservationCancelledBy = 'influencer' | 'admin' | 'brand';

export const RESERVATION_CANCELLED_BY_LABEL: Record<ReservationCancelledBy, string> = {
  influencer: '참여자 취소',
  admin: '관리자 취소',
  brand: '입점사 취소',
};

// 취소 카드 원장의 after(Json)에서 취소 구분을 읽는다.
export function parseReservationCancelledBy(after: unknown): ReservationCancelledBy | null {
  if (!after || typeof after !== 'object' || Array.isArray(after)) return null;
  const value = (after as Record<string, unknown>).cancelledBy;
  return typeof value === 'string' && Object.hasOwn(RESERVATION_CANCELLED_BY_LABEL, value)
    ? (value as ReservationCancelledBy)
    : null;
}

export function formatReservationDateTime(s: {
  visitDate: string;
  applicantTime?: string | null;
}): string {
  return s.applicantTime ? `${s.visitDate} ${s.applicantTime}` : s.visitDate;
}

// 카드용 — 「성인 2명 · 소아 0명 · 유아 1명」.
export function formatReservationHeadcount(s: {
  numAdults: number;
  numChildren: number;
  numInfants: number;
}): string {
  return `성인 ${s.numAdults}명 · 소아 ${s.numChildren}명 · 유아 ${s.numInfants}명`;
}

// 시트용 — 시트의 기존 표기 「성인2 + 소아1」를 따른다. 0명인 소아·유아는 적지 않는다.
export function formatSheetHeadcount(s: {
  numAdults: number;
  numChildren: number;
  numInfants: number;
}): string {
  const parts = [`성인${s.numAdults}`];
  if (s.numChildren > 0) parts.push(`소아${s.numChildren}`);
  if (s.numInfants > 0) parts.push(`유아${s.numInfants}`);
  return parts.join(' + ');
}
