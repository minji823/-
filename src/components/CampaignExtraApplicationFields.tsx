'use client';

import { CollapsibleSection } from '@/components/CollapsibleSection';
import { ExtraFieldLocaleInputs } from '@/components/ExtraFieldLocaleInputs';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  EXTRA_APPLICATION_DESCRIPTION_MAX_LENGTH,
  EXTRA_APPLICATION_FIELD_KIND_LABEL,
  EXTRA_APPLICATION_FIELD_KINDS,
  EXTRA_APPLICATION_FILE_DEFAULT_COUNT,
  EXTRA_APPLICATION_FILE_MAX_COUNT,
  EXTRA_APPLICATION_LABEL_MAX_LENGTH,
  EXTRA_APPLICATION_OPTION_MAX,
  optionLines,
  type ExtraApplicationFieldInput,
  type ExtraApplicationFieldKind,
} from '@/lib/domain';
import { EMPTY_LOCALIZED_TEXT, LOCALE_LABELS, LOCALES } from '@/lib/i18n/config';

// 캠페인이 정의하는 신청 추가 질문 한 개의 **편집 폼**. 목록·정렬·미리보기는
// CampaignApplicationFormBuilder가 소유하고, 이 파일은 한 필드의 입력만 담당한다
// (신청자가 보는 화면 안에서 그 자리에 펼쳐지는 편집기라 카드 껍데기를 갖지 않는다).
//
// 표시 필드(extraSchedules/extraSections)와 달리 **id가 payload에 실려 저장된다** —
// 답변(Application.extraAnswers)이 이 id로 붙기 때문이다. 그래서 폼 로컬 타입이 도메인
// 입력 타입과 같다.
export type ExtraApplicationFieldRow = ExtraApplicationFieldInput;

// 신규 필드. **호출부의 클릭 핸들러에서만** 만들어야 한다 — useState 초기화에서
// crypto.randomUUID()를 부르면 id가 DOM 속성으로 들어가 SSR 하이드레이션 mismatch가 난다.
export const emptyExtraApplicationFieldRow = (id: string): ExtraApplicationFieldRow => ({
  id,
  kind: 'text',
  label: { ...EMPTY_LOCALIZED_TEXT },
  description: { ...EMPTY_LOCALIZED_TEXT },
  required: false,
  optionsText: { ...EMPTY_LOCALIZED_TEXT },
  maxFiles: EXTRA_APPLICATION_FILE_DEFAULT_COUNT,
});

const translated = (r: ExtraApplicationFieldRow) =>
  !!r.label.en?.trim() ||
  !!r.label.vi?.trim() ||
  !!r.description.en?.trim() ||
  !!r.description.vi?.trim() ||
  !!r.optionsText.en?.trim() ||
  !!r.optionsText.vi?.trim();

export function ExtraApplicationFieldEditor({
  row,
  onChange,
  disabled = false,
}: {
  row: ExtraApplicationFieldRow;
  onChange: (next: ExtraApplicationFieldRow) => void;
  disabled?: boolean;
}) {
  const patch = (next: Partial<ExtraApplicationFieldRow>) => onChange({ ...row, ...next });
  const optionCount = optionLines(row.optionsText.ko).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 flex-1 space-y-1">
          <Label htmlFor={`${row.id}-kind`} className="text-xs">
            입력 형식
          </Label>
          <Select
            value={row.kind}
            disabled={disabled}
            onValueChange={(v) => patch({ kind: v as ExtraApplicationFieldKind })}
          >
            <SelectTrigger id={`${row.id}-kind`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EXTRA_APPLICATION_FIELD_KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {EXTRA_APPLICATION_FIELD_KIND_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex h-9 items-center gap-2">
          <Checkbox
            id={`${row.id}-required`}
            checked={row.required}
            disabled={disabled}
            onCheckedChange={(v) => patch({ required: !!v })}
          />
          <Label htmlFor={`${row.id}-required`} className="cursor-pointer">
            필수 입력
          </Label>
        </div>
      </div>

      <ExtraFieldLocaleInputs
        locales={['ko']}
        idPrefix={row.id}
        label={row.label}
        onLabelChange={(label) => patch({ label })}
        labelPlaceholder="예) 희망 촬영 시간대"
        labelMaxLength={EXTRA_APPLICATION_LABEL_MAX_LENGTH}
        value={row.description}
        onValueChange={(description) => patch({ description })}
        valueKind="text"
        valueFieldLabel="설명"
        valueRequired={false}
        valueMaxLength={EXTRA_APPLICATION_DESCRIPTION_MAX_LENGTH}
        disabled={disabled}
      />

      {/* 선택지는 **로케일별 textarea에 한 줄 하나**로 받는다. 선택지마다 ko/en/vi 입력
          3개를 반복하면 카드 안에 접힘이 중첩되어 관리가 어려워진다. 대신 "줄 수가
          로케일 간 일치해야 한다"를 검증으로 명시한다. */}
      {/* 첨부 개수. select의 선택지와 같은 자리(입력 형식 바로 아래)에 둔다 —
          kind가 정하는 파라미터라는 점이 같다. */}
      {row.kind === 'file' && (
        <div className="w-44 space-y-1">
          <Label htmlFor={`${row.id}-maxFiles`} className="text-xs">
            첨부 가능 개수
          </Label>
          <Select
            value={String(row.maxFiles)}
            disabled={disabled}
            onValueChange={(v) => patch({ maxFiles: Number(v) })}
          >
            <SelectTrigger id={`${row.id}-maxFiles`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: EXTRA_APPLICATION_FILE_MAX_COUNT }, (_, i) => i + 1).map(
                (n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}개
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
        </div>
      )}

      {row.kind === 'select' && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor={`${row.id}-options-ko`} className="text-xs">
              선택지 ({LOCALE_LABELS.ko}) * — 한 줄에 하나
            </Label>
            <span className="text-muted-foreground text-xs tabular-nums">
              {optionCount} / {EXTRA_APPLICATION_OPTION_MAX}개
            </span>
          </div>
          <Textarea
            id={`${row.id}-options-ko`}
            value={row.optionsText.ko}
            disabled={disabled}
            rows={4}
            placeholder={'오전\n오후\n상관없음'}
            onChange={(e) => patch({ optionsText: { ...row.optionsText, ko: e.target.value } })}
          />
        </div>
      )}

      <CollapsibleSection
        value={`${row.id}-translations`}
        title={
          translated(row)
            ? '영어 · 베트남어 (입력됨)'
            : '영어 · 베트남어 (미입력 — 한국어로 표시됩니다)'
        }
      >
        <div className="space-y-3">
          <ExtraFieldLocaleInputs
            locales={LOCALES.filter((l) => l !== 'ko')}
            idPrefix={row.id}
            label={row.label}
            onLabelChange={(label) => patch({ label })}
            labelMaxLength={EXTRA_APPLICATION_LABEL_MAX_LENGTH}
            value={row.description}
            onValueChange={(description) => patch({ description })}
            valueKind="text"
            valueFieldLabel="설명"
            valueRequired={false}
            valueMaxLength={EXTRA_APPLICATION_DESCRIPTION_MAX_LENGTH}
            disabled={disabled}
          />
          {row.kind === 'select' &&
            LOCALES.filter((l) => l !== 'ko').map((l) => (
              <div key={l} className="space-y-1">
                <Label htmlFor={`${row.id}-options-${l}`} className="text-xs">
                  선택지 ({LOCALE_LABELS[l]}) — 한국어와 같은 줄 수로, 같은 순서로
                </Label>
                <Textarea
                  id={`${row.id}-options-${l}`}
                  value={row.optionsText[l]}
                  disabled={disabled}
                  rows={4}
                  onChange={(e) =>
                    patch({ optionsText: { ...row.optionsText, [l]: e.target.value } })
                  }
                />
                <p className="text-muted-foreground text-xs tabular-nums">
                  {optionLines(row.optionsText[l] as string).length}줄 / 한국어 {optionCount}줄
                </p>
              </div>
            ))}
        </div>
      </CollapsibleSection>
    </div>
  );
}
