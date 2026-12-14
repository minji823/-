'use client';

import type { ReactNode } from 'react';

import { ExtraAnswerFields } from '@/components/ExtraAnswerFields';
import {
  SCHEDULE_CHANGE_LIMIT,
  SELF_SERVICE_CUTOFF_DAYS,
  type ApplicationFieldConfig,
  type ExtraAnswerDrafts,
  type ExtraApplicationField,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';

// 참여 확정 창의 본문 **한 벌**. 실제 창(ApplicationChangeDialogs)과 어드민 편집기
// (CampaignConfirmationFormBuilder)가 이걸 공유한다 — 두 벌로 두면 폭·안내 순서가
// 갈려 "미리보기가 거짓말을 하는" 상태가 된다.
//
// 창 껍데기(DialogHeader·DialogFooter)는 **호출부가 그린다** — 어드민 편집기는 자기
// 제목과 "캠페인을 저장해야 반영됩니다" 푸터가 따로 있어서, 여기서 그리면 두 벌이 된다
// (ApplicationForm이 폼만 그리고 창을 모르는 것과 같은 규약).
//
// **DialogContent 클래스는 여기서 내보낸다.** 기본 클래스에 max-height가 없어서 폼이
// 길어지면 푸터가 화면 밖으로 나가고, 폭은 `sm:` 변형으로 덮어써야 tailwind-merge가
// 기본 `sm:max-w-lg`를 이긴다. 실제 창과 편집기가 같은 값을 써야 미리보기가 거짓말을 안 한다.
export const CONFIRM_DIALOG_CONTENT_CLASS =
  'flex h-[100dvh] max-h-[100dvh] max-w-none flex-col gap-0 rounded-none p-0 ' +
  'sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-lg';

export function ConfirmParticipationBody({
  mode,
  fields,
  confirmationFields,
  drafts,
  onChangeDrafts,
  locale,
  applicationId,
  pending,
  error,
  preview,
}: {
  // 제목·버튼 문구만 갈린다. 확정은 되돌리기 어려운 동작이고 수정은 아니다.
  mode: 'confirm' | 'edit';
  // 날짜 이름 — 체험단 「이용일」 / 기자단 「발행 가능일」.
  fields: ApplicationFieldConfig;
  confirmationFields: readonly ExtraApplicationField[];
  drafts: ExtraAnswerDrafts;
  onChangeDrafts: (next: ExtraAnswerDrafts) => void;
  locale: Locale;
  applicationId: string;
  pending: boolean;
  // 클라이언트 검증 오류와 서버 오류가 같은 자리를 쓴다.
  error: string | null;
  // 어드민 편집기가 **필드 자리만** 자기 카드 목록으로 갈아끼운다. 있으면 실제 필드를
  // 그리지 않고 제출 버튼도 감춘다(ApplicationForm.preview와 같은 규약).
  //
  // 여기서는 `<fieldset disabled>` 트릭을 쓰지 않는다 — 잠글 컨트롤이 ExtraAnswerFields
  // 하나뿐이고 그건 이미 disabled prop이 있다. fieldset을 들이면 "편집 슬롯은 fieldset
  // 바깥"이라는 배치 제약만 따라오고 얻는 게 없다.
  preview?: { extraFieldsSlot: ReactNode };
}) {
  const confirming = mode === 'confirm';

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
      {/* 할 일이 먼저다 — 이 창의 목적이 "입력해야 확정"으로 바뀌었다. 아래 안내는
          *확정한 뒤의 규칙*이라 확정 버튼 바로 위가 오히려 읽힌다.
          정의가 없으면 이 자리가 통째로 비어 예전 안내-only 창과 같아진다. */}

      {preview ? (
        preview.extraFieldsSlot
      ) : (
        <ExtraAnswerFields
          fields={confirmationFields}
          drafts={drafts}
          onChange={onChangeDrafts}
          locale={locale}
          disabled={pending}
          idPrefix="confirm-extra"
          applicationId={applicationId}
        />
      )}

      {/* 구분선은 **위에 뭔가 있을 때만** 긋는다. 확정 정보를 정의하지 않은 캠페인은
          위 블록이 통째로 비어(ExtraAnswerFields가 null을 반환) 이 목록이 첫 자식이
          되는데, 그때 border-t를 그리면 머리말의 border-b와 붙어 선이 두 줄로 보인다.
          조건을 boolean prop으로 계산하지 않고 위치(:not(:first-child))로 두는 이유는,
          나중에 이 위에 블록이 하나 더 생겨도 규칙이 그대로 맞기 때문이다
          (CampaignDetailView의 `[&>section]:first:pt-0`과 같은 관례). */}
      {confirming && (
        <ul className="text-muted-foreground space-y-1 text-sm not-first:border-t not-first:pt-3">
          {/* 확정 정보를 받는 캠페인은 확정이 이 버튼으로 끝나지 않는다 — 관리자
              검토가 남았다는 사실을 누르기 **전에** 알려야, 확정을 눌렀는데 상태가
              「참여 확정」이 아닌 화면을 보고 실패로 읽지 않는다. */}
          {confirmationFields.length > 0 && (
            <li>· 제출하신 정보를 관리자가 검토한 뒤 참여가 확정됩니다.</li>
          )}
          <li>· 확정 후 {fields.visitDateShortLabel}에 맞춰 안내드립니다.</li>
          <li>
            · 일정 변경은 캠페인당 {SCHEDULE_CHANGE_LIMIT}회, {fields.visitDateShortLabel}{' '}
            {SELF_SERVICE_CUTOFF_DAYS}일 전까지 신청할 수 있습니다.
          </li>
          <li>
            · 참여가 어려워지면 {fields.visitDateShortLabel} {SELF_SERVICE_CUTOFF_DAYS}일 전까지
            마이페이지에서 취소할 수 있습니다.
          </li>
          {confirmationFields.length > 0 && (
            <li>· 입력한 정보는 확정 후에도 마이페이지에서 수정할 수 있습니다.</li>
          )}
        </ul>
      )}

      {error && <p className="text-destructive text-sm">{error}</p>}
    </div>
  );
}
