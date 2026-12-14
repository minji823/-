// 지원내역 변경(수정·취소·일정 변경) 정책. 화면과 서버가 같은 판단을 쓰도록
// 순수 함수·상수만 둔다 — 여기서 갈리면 폼은 열어주는데 서버가 막는 사고가 난다.
import { kstToday } from '../kst';
import { applicationStatusLabel, COMPLETED_STATUSES, type ApplicationStatus } from './application';
import type { ConfirmationReviewStatus } from './application-confirmation';
import type { ExtraApplicationAnswer } from './application-extra-field';
import { soleSourceStatus } from './application-state';
import { isPaidArticle, type CampaignType } from './campaign';

export type ApplicationChangeType =
  | 'application_edit'
  | 'application_cancel'
  | 'reapply'
  | 'schedule_change_request'
  | 'participation_cancel'
  | 'unavailable_notice'
  | 'schedule_adjust'
  | 'confirmation_edit'
  | 'confirmation_review'
  // 관리자가 지원 상태를 직접 취소로 옮긴 건. 본인 취소(participation_cancel)와
  // 라벨·페널티 주체가 다르고, 무엇보다 원장 한 줄이 없으면 취소 철회가 되돌릴
  // 상태를 알 수 없다.
  | 'admin_cancel'
  // 취소 철회 — before.status로 취소 직전 상태를 복구한 기록.
  | 'cancel_revert'
  // 미선정 철회 — 거절된 지원건을 검토 대기로 되돌린 기록.
  | 'reject_revert'
  // 참여 확정 기한 경과로 시스템이 취소한 건(cron/confirm-deadline). 검토 대기·선정
  // 두 상태에서 온다 — 직전 상태는 before.status가 기억한다.
  | 'deadline_cancel';

export type ApplicationChangeStatus = 'pending' | 'approved' | 'rejected' | 'voided';

// 변경 전/후로 남기는 이용 관련 값. 종류별로 채워지는 키가 다르다
// (일정 변경 요청은 visitDate·applicantTime만).
export interface ApplicationChangeSnapshot {
  // 이 기록 직전의 지원 상태. **취소 기록에서는 이 값이 취소 철회의 유일한 근거다** —
  // 지원건에는 `cancelled` 하나만 남고, participation_cancel은 selected·
  // confirmation_review·confirmed·in_progress·awaiting_return 어디서든 오므로
  // 이력 종류로는 역추정할 수 없다.
  status?: ApplicationStatus;
  visitDate?: string;
  applicantTime?: string | null;
  numAdults?: number;
  numChildren?: number;
  phone?: string | null;
  // 캠페인이 정의한 추가 질문의 답변(저장 형태 그대로). 검토 대기 단계의 수정에서만
  // 채워진다 — 일정 변경·취소 경로는 답변을 건드리지 않는다.
  // 라벨을 담지 않는 이유: 라벨은 캠페인 정의에 있고, 여기 복사하면 정의가 바뀔 때
  // 이력의 라벨과 현재 라벨이 갈린다. 이력 한 줄 요약은 "몇 개 바뀌었는지"만 쓴다.
  extraAnswers?: ExtraApplicationAnswer[];
  // 확정 정보 답변. confirmation_edit에서만 채워진다. 위와 같은 이유로 라벨은 담지 않는다.
  confirmationAnswers?: ExtraApplicationAnswer[];
}

// 어드민 지원내역 상세의 변경 이력 한 줄. 관리자 화면 전용이라 조정 메모·처리자
// 같은 내부 정보를 포함한다 — 인플루언서 응답(PublicApplicationView)에는 절대
// 싣지 않는다.
export interface ApplicationChangeEntry {
  id: string;
  type: ApplicationChangeType;
  status: ApplicationChangeStatus;
  before?: ApplicationChangeSnapshot;
  after?: ApplicationChangeSnapshot;
  // 승인·조정으로 실제 확정된 값 (요청값과 다를 수 있다).
  confirmedVisitDate?: string;
  confirmedApplicantTime?: string;
  reason?: string;
  rejectReason?: string;
  adminNote?: string;
  penaltyWaived: boolean;
  // 이 기록으로 실제 적용된 매너 온도 변화량. **관리자 화면 전용이다** — 취소 철회
  // 확인 창이 "몇 점을 되돌리는지" 보여주는 데 쓴다. PublicApplicationChangeEntry에는
  // 절대 싣지 않는다(본인이 자기 매너 온도를 보게 되는 사고).
  mannerDelta?: number;
  // 이용일 조정이 인플루언서 요청에서 나온 것인지 — 1회 소진 여부가 갈린다.
  requestedByInfluencer: boolean;
  actorName?: string;
  at: string;
}

// 인플루언서에게 보여줄 변경 이력 한 줄. 관리자 메모·처리자 이름은 담지 않는다
// — 본인이 알아야 하는 건 "무엇이 언제 어떻게 바뀌었고 사유가 무엇인지"까지다.
export interface PublicApplicationChangeEntry {
  id: string;
  type: ApplicationChangeType;
  status: ApplicationChangeStatus;
  before?: ApplicationChangeSnapshot;
  after?: ApplicationChangeSnapshot;
  confirmedVisitDate?: string;
  reason?: string;
  rejectReason?: string;
  penaltyWaived: boolean;
  // 관리자가 대행한 조정이라도 본인 요청이었으면 1회를 소진한다. 본인 화면에서도
  // 어느 쪽이었는지 드러나야 "왜 더 못 바꾸지"를 알 수 있다.
  requestedByInfluencer: boolean;
  // 처리 주체가 관리자인지(이름은 노출하지 않는다).
  byAdmin: boolean;
  at: string;
}

// 이력 한 줄을 문장으로 만드는 데 필요한 최소 형태. 어드민용·본인용 엔트리가
// 모두 이 모양을 만족하므로 두 화면이 같은 문구 규칙을 공유한다.
export interface ChangeEntryView {
  type: ApplicationChangeType;
  status: ApplicationChangeStatus;
  penaltyWaived: boolean;
  requestedByInfluencer?: boolean;
  before?: ApplicationChangeSnapshot;
  after?: ApplicationChangeSnapshot;
  confirmedVisitDate?: string;
}

// 종류 + 처리 결과. 일정 변경 요청만 승인/거절 절차를 타므로 그때만 결과를 붙인다.
export function changeEntryTitle(entry: ChangeEntryView, type: CampaignType): string {
  const label = applicationChangeTypeLabel(entry.type, type);
  if (entry.type === 'participation_cancel' && entry.penaltyWaived) {
    return `${label} (불이익 없음)`;
  }
  // 같은 조정이라도 본인 요청을 대행한 건은 1회를 소진하므로 구분해 적는다.
  if (entry.type === 'schedule_adjust') {
    return entry.requestedByInfluencer ? `${label} (요청 반영)` : `${label} (업체 사정)`;
  }
  // 확정 정보 검토도 승인/재제출 요청 두 결과를 갖는다 — 결과를 안 붙이면 이력에
  // 「확정 정보 검토」만 여러 줄 쌓여 무엇이 승인이고 무엇이 반려인지 알 수 없다.
  if (entry.type === 'confirmation_review') {
    return `${label} · ${CONFIRMATION_REVIEW_RESULT_LABEL[entry.status]}`;
  }
  // 철회는 "무엇으로 되돌렸는지"가 본문이다 — 제목만 「취소 철회」로 두면 이력에서
  // 복구된 단계를 알 수 없다. before/after 날짜가 없어 changeEntryDiff는 비고,
  // 이 함수만 캠페인 타입을 받으므로(기자단 라벨이 다르다) 여기서 붙인다.
  if (isRevertChange(entry.type)) {
    const restored = entry.after?.status;
    // 원고료 지급 여부는 false로 둔다 — 그 값이 바꾸는 라벨은 completed(제출 완료)
    // 하나인데, 철회가 되돌리는 상태(soleSourceStatus·취소 직전 상태)에 completed는
    // 없다(completed에서 취소로 가는 전이가 없다).
    return restored
      ? `${label} · ${applicationStatusLabel(restored, type, false)}으로 복구`
      : label;
  }
  if (entry.type !== 'schedule_change_request') return label;
  return `${label} · ${SCHEDULE_REQUEST_STATUS_LABEL[entry.status]}`;
}

// 확정 정보 검토 결과. 일정 변경과 달리 `rejected`가 "거절"이 아니라 **"재제출
// 요청"**이다 — 신청이 끝난 게 아니라 다시 내라는 뜻이라, 같은 낱말을 쓰면
// 인플루언서가 탈락으로 읽는다.
const CONFIRMATION_REVIEW_RESULT_LABEL: Record<ApplicationChangeStatus, string> = {
  approved: '승인',
  rejected: '재제출 요청',
  // 검토는 관리자가 즉시 판정하므로 이 둘로는 기록되지 않는다. Record라 채워 둔다.
  pending: '대기',
  voided: '무효',
};

// 확정 정보에 관한 줄인지. 이 둘은 「확정 정보 제출 기록」이 값 단위(이전 → 이후)로
// 따로 보여주므로, 같은 창의 「변경 이력」에서는 빼야 한 기록이 두 번 나오지 않는다.
export function isConfirmationChange(type: ApplicationChangeType): boolean {
  return type === 'confirmation_edit' || type === 'confirmation_review';
}

// `rejectReason` 줄에 붙일 이름. 위와 같은 이유로 확정 정보 검토만 다르게 부른다 —
// 두 화면이 각자 "거절 사유"를 하드코딩하고 있어 여기로 모은다.
export function changeEntryReasonLabel(type: ApplicationChangeType): string {
  return type === 'confirmation_review' ? '재제출 사유' : '거절 사유';
}

const SCHEDULE_REQUEST_STATUS_LABEL: Record<ApplicationChangeStatus, string> = {
  pending: '대기',
  approved: '승인',
  rejected: '거절',
  // 지원건이 끝나 처리할 수 없게 된 요청. 옆줄의 취소·미선정 기록이 이유를 말해준다.
  voided: '무효',
};

// "08-20 → 08-27 (요청: 08-25)" 형태. 확정값이 요청값과 다르면 함께 보여줘야
// 협의로 날짜가 바뀐 건이 드러난다.
export function changeEntryDiff(entry: ChangeEntryView): string | null {
  const from = entry.before?.visitDate;
  const requested = entry.after?.visitDate;
  const confirmed = entry.confirmedVisitDate;
  const to = confirmed ?? requested;
  if (!from || !to) {
    // 인원·연락처만 바뀐 수정 건.
    if (entry.type === 'application_edit') return headcountDiff(entry);
    // 확정 정보 수정 — 날짜를 건드리지 않으므로 개수 요약만 나온다. 이 분기를
    // 빼먹으면 이력에 제목만 뜨고 내용이 빈다.
    if (entry.type === 'confirmation_edit') {
      const changed = changedAnswerCount(
        entry.before?.confirmationAnswers,
        entry.after?.confirmationAnswers,
      );
      return changed > 0 ? `확정 정보 ${changed}개 변경` : null;
    }
    return null;
  }
  const negotiated =
    confirmed && requested && confirmed !== requested ? ` (요청: ${requested})` : '';
  return `${from} → ${to}${negotiated}`;
}

function headcountDiff(entry: ChangeEntryView): string | null {
  const b = entry.before;
  const a = entry.after;
  if (!b || !a) return null;
  const parts: string[] = [];
  if (b.numAdults !== a.numAdults) parts.push(`성인 ${b.numAdults}명 → ${a.numAdults}명`);
  if (b.numChildren !== a.numChildren) parts.push(`소아 ${b.numChildren}명 → ${a.numChildren}명`);
  if (b.phone !== a.phone) parts.push('연락처 변경');
  // 추가 질문 답변 — 라벨을 스냅샷에 담지 않으므로 개수로만 요약한다. 구체적인 값은
  // 지원자 상세의 「신청 정보」에 현재 답변이 그려져 있다.
  const changed = changedAnswerCount(b.extraAnswers, a.extraAnswers);
  if (changed > 0) parts.push(`추가 답변 ${changed}개 변경`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

// 답변이 몇 개 달라졌는지. 추가·삭제·수정을 모두 한 건으로 센다(fieldId 기준 비교).
function changedAnswerCount(
  before: ExtraApplicationAnswer[] | undefined,
  after: ExtraApplicationAnswer[] | undefined,
): number {
  const b = new Map((before ?? []).map((x) => [x.fieldId, JSON.stringify(x)]));
  const a = new Map((after ?? []).map((x) => [x.fieldId, JSON.stringify(x)]));
  let n = 0;
  for (const id of new Set([...b.keys(), ...a.keys()])) {
    if (b.get(id) !== a.get(id)) n += 1;
  }
  return n;
}

// 헤더 알림의 경과 시간. "며칠째 방치된 요청인지"만 알면 되므로 분·시간·일까지만
// 나눈다. 정확한 시각은 검토 창에 그대로 나온다.
export function formatElapsedKo(from: Date | string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(from).getTime()) / 60_000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

export const APPLICATION_CHANGE_TYPE_LABEL: Record<ApplicationChangeType, string> = {
  application_edit: '신청 내용 수정',
  application_cancel: '신청 취소',
  reapply: '재신청',
  participation_cancel: '참여 취소',
  schedule_change_request: '일정 변경 요청',
  unavailable_notice: '이용 불가 안내',
  schedule_adjust: '이용일 조정',
  confirmation_edit: '확정 정보 수정',
  confirmation_review: '확정 정보 검토',
  admin_cancel: '관리자 취소',
  cancel_revert: '취소 철회',
  reject_revert: '미선정 철회',
  deadline_cancel: '기한 경과 자동 취소',
};

// 기자단엔 이용일이 없다 — 조정한 것은 컨텐츠 발행 가능일이다. 이력 제목이 이 값을
// 쓰므로 여기서 갈라 두지 않으면 마이페이지·어드민 이력에 「이용일 조정」이 남는다.
export function applicationChangeTypeLabel(
  changeType: ApplicationChangeType,
  campaignType: CampaignType,
): string {
  if (changeType === 'schedule_adjust' && isPaidArticle(campaignType)) {
    return '발행 가능일 조정';
  }
  return APPLICATION_CHANGE_TYPE_LABEL[changeType];
}

// 일정일(체험단 이용일 / 기자단 발행 가능일)까지 이만큼 남아 있어야 인플루언서가
// 직접 변경·취소할 수 있다. 담당
// 부서가 숫자를 바꾸면 여기만 고치면 된다 (기획서 5장 "3일 기준").
export const SELF_SERVICE_CUTOFF_DAYS = 3;

// 일정 변경은 캠페인당 이 횟수만큼만 승인된다. 무엇이 이 횟수를 소진하는지는
// consumesScheduleChangeQuota 가 정한다 — 거절된 요청과 업체 사정 조정은 세지 않는다.
export const SCHEDULE_CHANGE_LIMIT = 1;

// 거절 창에서 눌러 채우는 문구 (08/04 회의 확정). 선택 후 손볼 수 있고,
// 입력된 문구가 인플루언서에게 그대로 전달된다.
export const REJECT_REASON_PRESETS: readonly string[] = [
  '업체 사정으로 일정 변경이 불가합니다.',
  '해당 일자에 캠페인이 마감되었습니다.',
] as const;

// 직접 처리할 수 있는 마지막 이용일. 이용일이 이 날짜 이후(같은 날 포함)면
// 본인이 변경·취소할 수 있고, 그 전이면 1:1 문의로 안내한다. 일정 변경 달력의
// 하한이기도 하다. 기준은 항상 KST — 브라우저 타임존을 믿으면 해외에서 접속한
// 사용자와 서버 판정이 어긋난다.
export function selfServiceCutoffDate(now: Date = new Date()): string {
  const kstNow = kstToday(now);
  const [y, m, d] = kstNow.split('-').map(Number);
  // UTC 기준으로 더해야 서머타임·로컬 타임존 영향을 받지 않는다.
  const shifted = new Date(Date.UTC(y, m - 1, d) + SELF_SERVICE_CUTOFF_DAYS * 24 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

// visitDate 는 'YYYY-MM-DD'. 같은 형식끼리는 사전순 비교가 곧 날짜 비교다.
export function canSelfServiceByDate(visitDate: string, now: Date = new Date()): boolean {
  return visitDate >= selfServiceCutoffDate(now);
}

// 참여 확정 기한을 적용하기 시작한 날. 기한(이용일 − 3일)이 이 날짜 이후인 건에만
// 확정 차단과 자동 취소가 걸린다 — 반영 시점에 이미 기한이 지나 있던 건은 운영
// 결정(2026-10-12)대로 예전처럼 둔다. 이용일이 모두 이 날짜 + 3일을 지나면 이 상수와
// confirmDeadlineApplies의 날짜 비교는 지워도 된다.
export const CONFIRM_DEADLINE_ENFORCED_FROM = '2026-10-13';

// 참여 확정의 마지막 날(이 날 23:59 KST까지 가능). 일정 변경·참여 취소의 컷오프와
// **같은 경계**다 — canSelfServiceByDate가 참인 마지막 날이 곧 이 날짜다.
export function confirmDeadlineDate(visitDate: string): string {
  const [y, m, d] = visitDate.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d) - SELF_SERVICE_CUTOFF_DAYS * 24 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

// 이 지원건에 참여 확정 기한이 걸리는지. 기자단은 적용하지 않는다(운영 결정) —
// 확정이 늦으면 리턴 마감이 줄어드는 문제는 있지만 자동 취소 대상으로 보지 않았다.
export function confirmDeadlineApplies(type: CampaignType, visitDate: string): boolean {
  return !isPaidArticle(type) && confirmDeadlineDate(visitDate) >= CONFIRM_DEADLINE_ENFORCED_FROM;
}

// 선정 건의 마이페이지(진행 안내·목록 카드)에 붙는 기한 안내 한 줄. 기한이 걸리지
// 않는 건(기자단·적용 시작 전 기한)은 null — 없는 기한을 안내하지 않는다.
export function confirmDeadlineNotice(type: CampaignType, visitDate: string): string | null {
  if (!confirmDeadlineApplies(type, visitDate)) return null;
  const [, m, d] = confirmDeadlineDate(visitDate).split('-').map(Number);
  return `참여 확정 기한: ${m}/${d} 23:59까지 · 기한이 지나면 자동 취소되며 불이익이 발생할 수 있습니다`;
}

// 참여 확정 기한이 지났는지. 인플루언서 확정 버튼·서버 액션·자동 취소 cron·관리자
// 경고가 **모두 이 함수 하나**로 판정한다 — 여기서 갈리면 버튼은 열려 있는데 자정
// cron이 취소하거나, 서버가 막는 건을 화면이 열어 주는 사고가 난다.
export function isConfirmDeadlinePassed(
  type: CampaignType,
  visitDate: string,
  now: Date = new Date(),
): boolean {
  return confirmDeadlineApplies(type, visitDate) && !canSelfServiceByDate(visitDate, now);
}

// 진행 상태별로 본인이 할 수 있는 일. 이용일 3일 기준은 여기서 보지 않는다 —
// 버튼 자체는 노출하고, 기한이 지났으면 1:1 문의 안내 창을 띄우기 때문이다.
export type SelfServiceAction =
  | 'edit'
  | 'cancel'
  | 'confirm'
  | 'schedule_change'
  | 'participation_cancel';

export function selfServiceActions(
  status: ApplicationStatus,
  type: CampaignType,
): readonly SelfServiceAction[] {
  // 기자단은 참여 확정 즉시 리턴 대기가 되므로 confirmed에 머물지 않는다 —
  // 체험단 표를 그대로 쓰면 확정하는 순간 버튼이 전부 사라진다.
  if (isPaidArticle(type)) {
    switch (status) {
      case 'pending':
        return ['edit', 'cancel'];
      case 'selected':
        return ['confirm', 'schedule_change', 'participation_cancel'];
      // 여기가 기자단의 "확정 이후" 구간이다. 콘텐츠를 제출하면(under_review)
      // 닫히고, 재제출 요청으로 되돌아오면 다시 열린다 — 1회 제한은 이력이
      // 따로 막으므로(countScheduleChangeQuota) 여기서 횟수를 보지 않는다.
      case 'awaiting_return':
        return ['schedule_change', 'participation_cancel'];
      // 확정정보 검토 중 — 확정 이후 구간과 같게 연다. 재제출은 별도 액션이 아니라
      // 「확정 정보 수정」 창(canEditConfirmationAnswers)이 담당한다.
      case 'confirmation_review':
        return ['schedule_change', 'participation_cancel'];
      // 자동 전이 이전에 확정된 건의 구제 경로.
      case 'confirmed':
        return ['schedule_change', 'participation_cancel'];
      default:
        return [];
    }
  }
  switch (status) {
    case 'pending':
      return ['edit', 'cancel'];
    // 선정 직후엔 참여 확정이 다음 할 일이다. 확정 전에도 일정 변경·취소는
    // 열어둔다 — 자리를 잡아두고 날짜만 조정하려는 경우가 있다.
    case 'selected':
      return ['confirm', 'schedule_change', 'participation_cancel'];
    // 확정정보 검토 중도 확정 이후 구간이다 — 「참여 확정」은 이미 눌렀으므로
    // confirm을 다시 내지 않는다.
    case 'confirmation_review':
    case 'confirmed':
      return ['schedule_change', 'participation_cancel'];
    default:
      // 체험이 시작된 뒤(in_progress~)와 종료 상태는 버튼을 노출하지 않는다.
      return [];
  }
}

// 일정을 아직 손댈 수 있는 구간. **흐름마다 경계가 다르다**:
//
//   체험 흐름 — 체험이 시작되면(in_progress~) 이용일은 지나간 값이 된다.
//   발행 흐름 — 컨텐츠 발행 가능일은 콘텐츠를 낼 때까지 미래값이다. 제출하면
//               (under_review) 닫히고, 재제출 요청으로 리턴 대기에 되돌아오면
//               다시 열린다.
//
// 일정에 관한 모든 판단의 경계라서 한 곳에 두고 아래 두 이름으로 읽는다.
export function isScheduleOpen(status: ApplicationStatus, type: CampaignType): boolean {
  if (
    status === 'pending' ||
    status === 'selected' ||
    status === 'confirmation_review' ||
    status === 'confirmed'
  ) {
    return true;
  }
  return isPaidArticle(type) && status === 'awaiting_return';
}

// 대기 중인 일정 변경 요청이 아직 의미가 있는 조건. 여기서 벗어나는 전이가 일어나면
// 남은 요청을 voided로 닫는다(voidPendingScheduleChanges). 관리자 「이용일 관리」의
// 노출 조건은 이보다 넓다 — canAdminManageVisit 참고.
export function canAdminAdjustSchedule(status: ApplicationStatus, type: CampaignType): boolean {
  return isScheduleOpen(status, type);
}

// 관리자 「이용일 관리」(이용일 조정 · 이용 불가 안내 · 불이익 없이 취소)를 열 수 있는
// 구간. 화면(ApplicantDetailDialog)과 서버(loadApplicationForAdmin)가 같이 쓴다.
//
// 체험단은 일정이 닫힌 뒤인 **체험 진행 중 · 리턴 대기에서도 연다**(2026-11-17 운영
// 요청). 예정된 날 방문하지 못하거나 일정을 바꿔야 하는 건이 그 단계에서도 생기는데,
// 처리할 경로가 상태 직접 이동(매너 온도 감점이 붙는 취소)뿐이었다. 이때도 **상태는
// 그대로 두고 이용일만 바꾼다** — 리턴 대기 건은 리턴 마감을 같은 일수만큼 함께
// 옮긴다(shiftedContentDueAt).
//
// isScheduleOpen 자체를 넓히지 않는 이유: 그 함수는 인플루언서 쪽 일정 안내 노출
// (showsScheduleNotice)과 대기 요청의 유효 구간(canAdminAdjustSchedule)도 정한다. 리턴
// 대기 화면에 "일정이 변경되었습니다"를 띄우면 마감일 변경으로 읽히고, 체험이 시작된
// 건의 요청을 살려 두면 인플루언서 셀프 변경이 열린 것처럼 남는다. 관리자 처리만 넓힌다.
// 리턴 확인 중(under_review) 이후는 열지 않는다.
export function canAdminManageVisit(status: ApplicationStatus, type: CampaignType): boolean {
  if (isScheduleOpen(status, type)) return true;
  return !isPaidArticle(type) && (status === 'in_progress' || status === 'awaiting_return');
}

// 일정 관련 안내(변경 요청·승인·거절·이용 불가)를 인플루언서 화면에 띄울지.
//
// 체험 흐름에서 리턴 대기 이후 감추는 이유: 이용일은 이미 지나간 값이고, 그 단계의
// 화면에는 **콘텐츠 등록 마감일**이 함께 있어 "일정이 변경되었습니다"가 마감일이 바뀐
// 것으로 읽힌다. 이력 자체는 「변경 이력」 아코디언에 그대로 남는다.
//
// 발행 흐름은 그 구간이 곧 변경 가능 구간이라 감출 수 없다 — 대신 문구를 "발행
// 가능일"로 못 박아 마감일과 구분한다(ApplicationProgressNotice).
export function showsScheduleNotice(status: ApplicationStatus, type: CampaignType): boolean {
  return isScheduleOpen(status, type);
}

// 같은 캠페인에 다시 지원할 때의 처리. 그 캠페인에 낸 **가장 최근 지원건** 하나로
// 정한다(appliedAt 최신순 첫 행 — 되살린 행은 appliedAt을 새로 찍으므로 늘 최신이다).
//
//   new     — 지원 이력이 없거나, 최근 건이 리턴 승인까지 끝났다(completed, 원고료
//             지급 건은 paid까지 — COMPLETED_STATUSES). 새 행을 만든다(2026-12-09).
//             모집 인원은 업체가 광고를 몇 회 집행하느냐로 정해지므로, 같은 사람의
//             재참여도 새 지원과 똑같이 한 자리로 세고 일정 변경 1회 같은 건 단위
//             규칙도 새로 적용된다. 대기 기간·횟수 제한은 없다.
//   revive  — 최근 건이 검토 대기 단계에서 본인이 취소한 건이다(원장의 마지막 기록이
//             application_cancel). 그 행을 pending으로 되살린다 — 끝난 참여가 아니라
//             덮어써도 잃을 이력이 없다.
//   blocked — 그 밖의 전부. 진행 중이거나, 미선정·선정 이후 취소(본인·관리자)·
//             노쇼로 끝났다. 관리자 취소·선정 이후 취소는 마지막 기록이
//             participation_cancel·admin_cancel이라 revive에 걸리지 않는다.
//
// 신청 액션(applyToCampaignAction)과 신청 버튼 차단(getBlockedCampaignIds)이 같이
// 쓴다 — 갈리면 버튼은 열렸는데 서버가 막거나 그 반대가 된다.
export type ReapplyMode = 'new' | 'revive' | 'blocked';

export function reapplyMode(
  latest: {
    status: ApplicationStatus;
    latestChangeType: ApplicationChangeType | null | undefined;
  } | null,
): ReapplyMode {
  if (!latest) return 'new';
  if (COMPLETED_STATUSES.includes(latest.status)) return 'new';
  if (latest.latestChangeType === 'application_cancel') return 'revive';
  return 'blocked';
}

// 종료 상태를 되돌린 기록의 종류. latestCancelChange가 "이 취소는 이미 해소됐다"를
// 판정할 때, 그리고 이력 제목이 복구 대상을 덧붙일 때 함께 쓴다.
export function isRevertChange(type: ApplicationChangeType): boolean {
  return type === 'cancel_revert' || type === 'reject_revert';
}

// 철회로 되살릴 수 있는 종료 상태. `completed`·`paid`는 정상 종료라 되돌릴 것이
// 없고, `no_show`는 넣지 않았다 — 감점(-10)이 붙는 처리라 되돌리는 규칙을 따로
// 정해야 한다(요청되면 그때 더한다).
export const REVERTIBLE_TERMINAL_STATUSES: readonly ApplicationStatus[] = ['cancelled', 'rejected'];

export function canRevertTerminalStatus(status: ApplicationStatus): boolean {
  return REVERTIBLE_TERMINAL_STATUSES.includes(status);
}

// 지원건을 `cancelled`로 옮긴 기록의 종류. 세 경로가 모두 여기 모인다 —
// 검토 전 본인 취소 / 선정 이후 취소(본인·업체 사정) / 관리자 직접 취소.
export const CANCEL_CHANGE_TYPES: readonly ApplicationChangeType[] = [
  'application_cancel',
  'participation_cancel',
  'admin_cancel',
  'deadline_cancel',
];

export function isCancelChange(type: ApplicationChangeType): boolean {
  return CANCEL_CHANGE_TYPES.includes(type);
}

// 지금 이 지원건을 취소 상태로 만든 원장 기록. 최신순 목록을 받는다.
//
// 취소보다 **새로운** 재신청·철회 기록이 있으면 그 취소는 이미 해소된 것이라 null이다
// — 취소 종류만 찾으면 되살아난 건의 옛 취소를 집는다. 철회는 이 기록에서 복구할
// 상태(before.status)와 되돌릴 감점(mannerDelta)을 함께 읽으므로 행 전체를 돌려준다.
export function latestCancelChange<
  T extends { type: ApplicationChangeType; before?: ApplicationChangeSnapshot },
>(entriesNewestFirst: readonly T[]): T | null {
  const latest = entriesNewestFirst.find(
    (e) => isCancelChange(e.type) || isRevertChange(e.type) || e.type === 'reapply',
  );
  return latest && isCancelChange(latest.type) ? latest : null;
}

// 철회로 복구할 상태. 화면(카드 노출·확인 문구)과 서버(실제 복구)가 같은 답을 써야
// 하므로 판정을 도메인 한 곳에 둔다. 근거는 둘이고 **정확한 쪽을 먼저 본다**:
//
//   1) 취소 기록의 before.status — 취소는 여섯 갈래에서 오므로 이것만이 근거다
//   2) 전이표(soleSourceStatus) — 미선정은 pending에서만 오므로 표가 답을 준다
//
// 2번이 1번의 폴백처럼 보이지만 아니다: `cancelled`는 진입 경로가 여러 개라
// soleSourceStatus가 항상 null이다. 스냅샷 없는 옛 취소 건이 조용히 되살아나는 일은
// 생기지 않는다(그런 건은 백필로 스냅샷을 채운다 — inferPreCancelStatus).
export function revertTargetStatus(args: {
  status: ApplicationStatus;
  campaignType: CampaignType;
  entriesNewestFirst: readonly {
    type: ApplicationChangeType;
    before?: ApplicationChangeSnapshot;
  }[];
}): ApplicationStatus | null {
  if (!canRevertTerminalStatus(args.status)) return null;
  const snapshot = latestCancelChange(args.entriesNewestFirst)?.before?.status;
  if (snapshot) return snapshot;
  return soleSourceStatus(args.status, args.campaignType);
}

export interface PreCancelInference {
  status: ApplicationStatus;
  // 지원건에 남은 흔적으로 **확정적으로** 좁혀진 값인지. false면 어디서 취소됐는지
  // 알 수 없어 최초 상태로 되돌리는 폴백이다.
  certain: boolean;
  // 무엇을 근거로 골랐는지. 백필 리포트와 관리자 메모에 그대로 실린다.
  reason: string;
}

// 스냅샷이 없는 옛 취소 건의 직전 상태를 지원건에 남은 흔적으로 추정한다.
//
// **백필 전용이다.** 런타임 철회 경로(revertCancellationAction)는 스냅샷만 믿는다 —
// 추정을 상시 폴백으로 두면 "기록이 없어도 대충 되돌아간다"가 되어, 스냅샷을 남기지
// 않는 새 취소 경로가 생겨도 아무도 눈치채지 못한다. 여기 있는 이유는 이미 취소된
// 기존 데이터를 한 번 정리하기 위해서다(scripts/backfill-cancel-snapshots.ts).
//
// 캠페인 타입을 보지 않는다: 흔적 세 개(리턴 마감·검토 결과·확정 시각)가 두 흐름에서
// 같은 뜻이고, 기자단의 `confirmed`도 리턴 대기로 나가는 길이 열려 있어 복구값으로
// 성립한다(PUBLISH_TRANSITIONS).
export function inferPreCancelStatus(args: {
  latestCancelType: ApplicationChangeType | null;
  penaltyWaived: boolean;
  hasConfirmedAt: boolean;
  hasContentDueAt: boolean;
  confirmationReviewStatus: ConfirmationReviewStatus | null;
}): PreCancelInference {
  // 리턴 마감은 리턴 대기에 **착지할 때만** 잡힌다. 그 상태에서 취소가 열려 있는 것은
  // 기자단뿐이고(확정 즉시 리턴 대기라 그 자리가 곧 확정 이후 구간이다), 제출하면
  // (under_review) 두 흐름 모두 취소 경로가 닫힌다.
  if (args.hasContentDueAt) {
    return { status: 'awaiting_return', certain: true, reason: '리턴 마감이 잡혀 있음' };
  }
  // 검토가 끝나지 않은 채 취소됐다. 승인(approved)이면 이미 다음 상태로 넘어가 있다.
  if (
    args.confirmationReviewStatus === 'submitted' ||
    args.confirmationReviewStatus === 'rejected'
  ) {
    return {
      status: 'confirmation_review',
      certain: true,
      reason: '확정정보 검토가 끝나지 않음',
    };
  }
  // 참여 확정을 눌렀다. 이 추정이 다루는 옛 건(스냅샷 도입 이전)에서는 **체험 진행
  // 중(in_progress)에서 취소가 일어나지 않았다** — 셀프 버튼도(selfServiceActions),
  // 당시 어드민 처리도(isScheduleOpen) 그 상태에서는 열리지 않았다. 그래서 확정이
  // 마지막으로 취소 가능한 자리다. 지금은 관리자 「불이익 없이 취소」가 체험 진행 중 ·
  // 리턴 대기에서도 열리지만(canAdminManageVisit) 그 경로는 스냅샷을 남기므로 이 추정을
  // 거치지 않는다.
  if (args.hasConfirmedAt) {
    return { status: 'confirmed', certain: true, reason: '참여 확정 시각이 있음' };
  }
  // 여기부터는 확정 흔적이 전혀 없다 — 취소 종류로 좁힌다.
  if (args.latestCancelType === 'application_cancel') {
    return { status: 'pending', certain: true, reason: '검토 대기 단계의 본인 취소' };
  }
  // 본인의 참여 취소는 검토 대기에서 할 수 없다(selfServiceActions: pending은 신청
  // 취소뿐). 확정 흔적이 없으니 선정됨에서 취소한 것이다.
  if (args.latestCancelType === 'participation_cancel' && !args.penaltyWaived) {
    return { status: 'selected', certain: true, reason: '선정 이후 본인 취소' };
  }
  // 관리자 취소(면제 취소·상태 직접 이동)는 **검토 대기 구간에서도** 일어난다.
  // 어디서 취소됐는지 알 수 없어 최초 상태로 되돌린다 — 잘못 선정해 정원을 물리고
  // 인플루언서 화면에 「선정됨」을 띄우는 것보다, 심사 대기줄로 돌려보내고 관리자가
  // 다시 선정하는 편이 되돌리기 쉽다(선정 알림톡도 그때 정상적으로 나간다).
  return {
    status: 'pending',
    certain: false,
    reason: '관리자 취소 + 확정 흔적 없음 → 최초 상태',
  };
}

// 끝난 건 카드에 붙일 설명. 같은 `취소` 상태라도 어느 단계에서 왜 취소됐는지에
// 따라 재신청 가능 여부와 불이익이 갈리므로, 목록에서 바로 구분되게 한다.
export interface ClosedReason {
  label: string;
  note?: string;
}

export function closedReason(
  status: ApplicationStatus,
  latestChangeType: ApplicationChangeType | null | undefined,
  penaltyWaived: boolean,
): ClosedReason | null {
  if (status === 'rejected') return { label: '선정되지 않음' };
  if (status === 'no_show') {
    return { label: '노쇼', note: '향후 서비스 이용에 불이익이 있을 수 있습니다.' };
  }
  if (status !== 'cancelled') return null;

  switch (latestChangeType) {
    case 'application_cancel':
      return { label: '검토 전 직접 취소', note: '같은 캠페인에 다시 신청할 수 있습니다.' };
    case 'participation_cancel':
      return penaltyWaived
        ? { label: '업체 사정으로 취소', note: '이번 취소는 불이익이 적용되지 않습니다.' }
        : { label: '선정 이후 직접 취소' };
    case 'admin_cancel':
      return { label: '관리자 취소' };
    case 'deadline_cancel':
      return { label: '기한 경과로 자동 취소' };
    default:
      // 원장 없이 상태만 바뀐 건. admin_cancel이 생긴 뒤로는 나올 수 없지만,
      // 라벨이 비면 카드에 아무 설명이 없어 폴백을 남긴다.
      return { label: '관리자 취소' };
  }
}

// 이력 한 줄이 "일정 변경 1회" 를 소진하는지. 기준은 임박 여부가 아니라 **누가
// 요청했는지**다 — 정책이 막으려는 건 인플루언서가 일정을 여러 번 바꾸는 것이고,
// 이용일이 임박했는지는 우연히 그렇게 된 상태일 뿐이다.
//
//   일정 변경 요청 + 승인          → 소진 (본인이 직접 요청)
//   이용일 조정 + 인플루언서 요청   → 소진 (임박해서 1:1 문의로 들어온 건의 대행)
//   이용일 조정 + 업체 사정        → 소진 안 함
//
// 대행 건을 세지 않으면 임박 → 문의 → 조정을 반복해 제한을 무한히 우회할 수 있다.
export function consumesScheduleChangeQuota(entry: ScheduleQuotaEntry): boolean {
  if (entry.type === 'schedule_change_request') return entry.status === 'approved';
  return entry.type === 'schedule_adjust' && entry.requestedByInfluencer === true;
}

export interface ScheduleQuotaEntry {
  type: ApplicationChangeType;
  status: ApplicationChangeStatus;
  requestedByInfluencer?: boolean;
}

export function countScheduleChangeQuota(entries: readonly ScheduleQuotaEntry[]): number {
  return entries.filter(consumesScheduleChangeQuota).length;
}
