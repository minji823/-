// 참여 확정 시점에 받는 추가 정보 — **정의·답변의 형태는 신청 추가 필드와 같다**
// (application-extra-field.ts의 타입·파서·검증·조립을 그대로 쓴다). 다른 것은
// "언제 묻는가"와 "언제 강제하는가"뿐이라, 여기에는 그 차이만 둔다.
//
// 복제하지 않는 이유: 형태가 한 글자도 다르지 않아서 복제하면 500줄짜리 쌍둥이가
// 생기고, `file` kind 하나를 고칠 때 두 곳을 손대야 하며, 결정적으로 ExtraAnswerFields·
// ExtraApplicationFieldEditor·AttachmentField 재사용이 타입 캐스팅 없이는 불가능해진다.
// (캠페인 표시 필드를 별도 모듈로 가른 것은 그쪽이 id도 답변도 없는 **다른 타입**이라서다.)
//
// 저장 위치
//   · 정의 → Campaign.extraConfirmationFields
//   · 답변 → Application.confirmationAnswers

import type { ApplicationStatus } from './application';
import type { ApplicationChangeSnapshot, ApplicationChangeType } from './application-change';
import {
  extraAnswerDrafts,
  resolveExtraAnswerViews,
  type ExtraApplicationAnswer,
  type ExtraApplicationField,
} from './application-extra-field';
import type { LocalizedJsonText } from './campaign-extra-field';

// 확정 창은 [참여 확정] 버튼을 누르는 자리다 — 폼이 길면 확정 자체를 미루고, 그러다
// 3일 기한을 넘긴다. 신청 폼(10개)보다 좁게 잡는다.
export const EXTRA_CONFIRMATION_FIELD_MAX = 5;

// 검증 에러 문구에 쓰는 이름. 안 넘기면 "신청 추가 필드 라벨은…"이 떠서 관리자가
// 어느 창의 문제인지 못 찾는다.
export const CONFIRMATION_FIELD_NOUN = '확정 정보 필드';

// 확정정보 검토의 하위 상태. **undefined = 검토 대상이 아님**(확정정보 미정의
// 캠페인 · 관리자 대행 확정). 리턴 콘텐츠 검수(ReturnContentStatus)와 같은 세 값을
// 쓴다 — 같은 "제출 → 검수 → 승인/재제출" 구조라 이름이 갈리면 두 화면이 다르게 읽힌다.
export type ConfirmationReviewStatus = 'submitted' | 'approved' | 'rejected';

// 필수인데 아직 안 채워진 필드(정의 순서).
//
// **관리자 대행 확정이 필수 검사를 건너뛴 결과를 화면이 찾아내는 유일한 근거다.**
// 플래그 컬럼을 두지 않는 이유: 값을 채운 뒤 플래그를 내리는 걸 잊으면 영원히
// 거짓말이 된다. 정의 ↔ 답변 대조는 언제 봐도 사실이다.
//
// 정의의 kind가 authority이므로(extraAnswerDrafts) 관리자가 종류를 바꾼 답변은
// 미응답으로 센다(구글맵 링크 ↔ 텍스트 전환만 예외 — answerFitsField) — 그게 실제로 화면에 보이는 상태와 같다.
export function missingRequiredExtraAnswers(
  fields: readonly ExtraApplicationField[],
  answers: readonly ExtraApplicationAnswer[],
): ExtraApplicationField[] {
  const drafts = extraAnswerDrafts(fields, answers);
  return fields.filter((f) => {
    if (!f.required) return false;
    const d = drafts[f.id];
    if (!d) return true;
    if (f.kind === 'text' || f.kind === 'textarea' || f.kind === 'map_link') return !d.text.trim();
    if (f.kind === 'date') return !d.date;
    if (f.kind === 'date_range') return !d.date || !d.endDate;
    if (f.kind === 'file') return d.files.length === 0;
    return d.optionIndex === '';
  });
}

// 확정정보 검토 단계를 거쳐야 하는가.
//
// 두 가지가 모두 참일 때만 검토한다:
//   · 캠페인이 확정정보를 정의했다 — 없으면 검토할 것이 없고, 단계만 늘면 인플루언서는
//     확정을 눌렀는데 확정이 안 되는 화면을 보게 된다.
//   · 인플루언서 자가 확정이다 — 관리자 대행 확정은 관리자가 곧 검토자라 자기 입력을
//     자기가 승인하는 빈 왕복이 된다(대행 확정은 답변 자체가 빈 배열이다).
//
// 확정 경로가 여럿(자가 확정·대행 확정·향후 추가)이라 판단을 여기 한 곳에 모은다.
export function confirmationNeedsReview(
  fields: readonly ExtraApplicationField[],
  byAdmin: boolean,
): boolean {
  return fields.length > 0 && !byAdmin;
}

// 확정 정보를 아직 고칠 수 있는 구간. 주체마다 경계가 다르다.
//
//   인플루언서 — **검토 중(confirmation_review)에만.** 승인되는 순간 그 값으로 실제
//                예약·수배가 걸리므로, 그 뒤의 변경은 시스템이 조용히 받으면 안 된다
//                (업체는 옛 값으로 준비를 마친 상태다). 변경이 필요하면 1:1 문의로 받는다.
//   관리자     — 확정 이후 구간 + 검수 단계까지. 사후 기록 보정(누락 파일 재수집,
//                전화로 받아 적기)이 실제 운영이다. 종료 상태에서는 잠근다 — 기록이
//                확정된 뒤의 변경은 이력 없이 남으면 안 된다.
//
// 인플루언서에게 창이 닫히는 걸 걱정하지 않아도 되는 이유: 확정정보를 정의한 캠페인의
// 자가 확정은 **항상** confirmation_review를 거친다(confirmationNeedsReview). 즉 제출한
// 값을 승인 전에 고칠 기회가 모두에게 한 번은 열린다. 관리자 대행 확정만 검토를
// 건너뛰는데, 그 건은 답변이 빈 배열이라 인플루언서가 고칠 값 자체가 없다.
//
// `confirmation_review`가 곧 **재제출 경로**이기도 하다 — 관리자가 재제출을 요청하면
// 상태는 여기 머물고, 인플루언서는 같은 창으로 답변을 고쳐 다시 낸다
// (saveConfirmationAnswers가 하위 상태를 submitted로 되돌린다). 검토 중(submitted)에도
// 열어두는 이유: 오타 하나를 고치려고 관리자의 반려를 기다리게 할 이유가 없다.
export function canEditConfirmationAnswers(
  status: ApplicationStatus,
  by: 'influencer' | 'admin',
): boolean {
  if (by === 'influencer') return status === 'confirmation_review';
  // 기자단은 확정 즉시 awaiting_return이 되어 `confirmed`에 머물지 않는다 — 그래서
  // 상태 이름을 나열하되 두 흐름을 모두 담는다.
  return (
    status === 'confirmation_review' ||
    status === 'confirmed' ||
    status === 'in_progress' ||
    status === 'awaiting_return' ||
    status === 'under_review'
  );
}

// 확정 정보를 보여줄지. 확정 전에는 존재할 수 없고, 정의가 없으면 볼 것도 없다.
export function showsConfirmationAnswers(
  fields: readonly ExtraApplicationField[],
  status: ApplicationStatus,
): boolean {
  return (
    fields.length > 0 && status !== 'pending' && status !== 'selected' && status !== 'rejected'
  );
}

// ---------------------------------------------------------------------------
// 확정 정보 제출·검토 기록
// ---------------------------------------------------------------------------
//
// 리턴 콘텐츠의 「지난 제출 기록」(ReturnContentHistory)에 대응하는 자리다. 다만
// **별도 이력 표를 만들지 않고 변경 이력 원장에서 도출한다** — 필요한 재료가 이미
// 전부 원장에 있기 때문이다:
//
//   · confirmation_edit   → before/after에 그때의 답변 스냅샷이 통째로 들어 있다
//   · confirmation_review → status(승인/재제출 요청) + rejectReason
//
// 리턴 콘텐츠가 별도 표를 쓴 이유는 "현재 제출"을 읽는 경로가 여럿이고 전부
// `returnContent` 단일 관계를 전제하기 때문인데, 확정 정보에는 그런 관계가 없다
// (답변은 Application의 컬럼 하나다). 표를 새로 만들면 같은 사실이 두 곳에 적힌다.
//
// **첫 제출은 원장에 없다** — 참여 확정이 곧 첫 제출이라 "변경"이 아니기 때문이다.
// 대신 첫 수정의 `before`가 그 값을 보존하므로, 값 단위 diff를 보면 원래 무엇을
// 냈는지가 그대로 드러난다(리턴 콘텐츠가 1차 제출본을 보여주는 것과 같은 효과).

// 한 필드가 어떻게 바뀌었는지. 라벨·값은 이미 로케일 해석이 끝나 있다.
export interface ConfirmationAnswerChange {
  fieldId: string;
  label: string;
  // 미응답이었으면 빈 문자열이다 — 화면이 "(없음)"으로 표기한다.
  before: string;
  after: string;
}

// 기록 한 줄. 원장 엔트리 하나가 그대로 한 줄이 된다(회차 번호를 매기지 않는 이유는
// 아래 confirmationHistory 주석 참고).
export interface ConfirmationHistoryEntry {
  id: string;
  kind: 'edit' | 'review';
  at: string;
  byAdmin: boolean;
  // kind === 'review'
  approved?: boolean;
  reason?: string;
  // kind === 'edit'
  changes?: ConfirmationAnswerChange[];
}

// 두 화면의 이력 엔트리가 모두 만족하는 최소 형태. 어드민은 actorName으로, 본인
// 화면은 byAdmin으로 주체를 표기해 모양이 다르므로 둘 다 받아 하나로 정규화한다.
export interface ConfirmationHistorySource {
  id: string;
  type: ApplicationChangeType;
  status: string;
  before?: ApplicationChangeSnapshot;
  after?: ApplicationChangeSnapshot;
  rejectReason?: string;
  at: string;
  byAdmin?: boolean;
  actorName?: string;
}

// 바뀐 필드만, 정의 순서대로. 정의가 authority이므로 관리자가 지운 필드의 변경은
// 나오지 않는다 — 라벨을 붙일 수 없는 값을 "알 수 없는 항목"으로 늘어놓는 것보다
// 낫다(resolveExtraAnswerViews와 같은 규약).
export function confirmationAnswerChanges(
  before: readonly ExtraApplicationAnswer[] | undefined,
  after: readonly ExtraApplicationAnswer[] | undefined,
  fields: readonly ExtraApplicationField[],
  pick: (v: LocalizedJsonText) => string,
): ConfirmationAnswerChange[] {
  const b = resolveExtraAnswerViews(fields, before ?? [], pick);
  const a = resolveExtraAnswerViews(fields, after ?? [], pick);
  const changes: ConfirmationAnswerChange[] = [];
  for (let i = 0; i < fields.length; i++) {
    // 같은 정의로 양쪽을 풀었으므로 인덱스가 곧 같은 필드다.
    if (b[i].value === a[i].value) continue;
    changes.push({
      fieldId: fields[i].id,
      label: a[i].label,
      before: b[i].value,
      after: a[i].value,
    });
  }
  return changes;
}

// 원장에서 확정 정보에 관한 줄만 골라 기록으로 만든다. **입력 순서를 그대로 둔다** —
// 두 호출부가 이미 최신순으로 정렬해 넘기고, 여기서 다시 정렬하면 그 규약이 갈린다.
//
// 회차 번호(1차·2차)를 매기지 않는 이유: 리턴 콘텐츠는 제출이 곧 회차라 번호가
// 사실이지만, 확정 정보는 검토 없이도 값을 고칠 수 있어(canEditConfirmationAnswers)
// 수정 횟수와 검토 횟수가 어긋난다. 번호를 붙이면 있지도 않은 회차를 만들어낸다.
export function confirmationHistory(
  entries: readonly ConfirmationHistorySource[],
  fields: readonly ExtraApplicationField[],
  pick: (v: LocalizedJsonText) => string,
): ConfirmationHistoryEntry[] {
  const out: ConfirmationHistoryEntry[] = [];
  for (const e of entries) {
    // actorName은 관리자 행위일 때만 채워진다(원장의 actor 규약).
    const byAdmin = e.byAdmin ?? e.actorName !== undefined;
    if (e.type === 'confirmation_review') {
      out.push({
        id: e.id,
        kind: 'review',
        at: e.at,
        byAdmin,
        approved: e.status === 'approved',
        ...(e.rejectReason ? { reason: e.rejectReason } : {}),
      });
      continue;
    }
    if (e.type !== 'confirmation_edit') continue;
    const changes = confirmationAnswerChanges(
      e.before?.confirmationAnswers,
      e.after?.confirmationAnswers,
      fields,
      pick,
    );
    // 바뀐 값이 하나도 없는 저장(폼을 열었다 그대로 저장)은 기록할 내용이 없다.
    if (changes.length === 0) continue;
    out.push({ id: e.id, kind: 'edit', at: e.at, byAdmin, changes });
  }
  return out;
}
