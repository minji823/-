'use client';

import { Plus } from 'lucide-react';

import { CollapsibleSection } from '@/components/CollapsibleSection';
import { ExtraFieldLocaleInputs } from '@/components/ExtraFieldLocaleInputs';
import { SortableFieldCard, SortableFieldList } from '@/components/SortableFieldList';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CAMPAIGN_EXTRA_SCHEDULE_MAX,
  EXTRA_SCHEDULE_KIND_LABEL,
  EXTRA_SCHEDULE_KINDS,
  isCampaignExtraScheduleBlank,
  type CampaignExtraScheduleInput,
  type CampaignExtraScheduleKind,
} from '@/lib/domain';
import { EMPTY_LOCALIZED_TEXT, LOCALES, type LocalizedText } from '@/lib/i18n/config';

// 폼 로컬 행 — 저장 형태에는 id가 없다(표시 전용 값에 아무도 안 읽는 식별자를 남기지
// 않는다). dnd-kit이 안정적인 정렬 키를 요구해서 폼에서만 붙였다가 payload에서 뗀다.
export type ExtraScheduleRow = CampaignExtraScheduleInput & { id: string };

// 프리필용 결정적 id. **useState 초기화 함수에서 crypto.randomUUID()를 부르면 안 된다**
// — 이 id가 DOM id/htmlFor로 들어가므로 SSR과 하이드레이션이 다른 값을 만들어 mismatch가
// 난다. 신규 추가는 클릭 핸들러(클라이언트 전용)에서만 UUID를 만든다.
export const extraScheduleRowId = (index: number) => `extra-schedule-${index}`;

const emptyRow = (id: string): ExtraScheduleRow => ({
  id,
  kind: 'range',
  label: { ...EMPTY_LOCALIZED_TEXT },
  startAt: '',
  endAt: '',
});

const hasTranslation = (label: LocalizedText) => !!label.en?.trim() || !!label.vi?.trim();

// 일정 정보 추가 필드 — 상세 페이지 사이드바 stat 박스의 고정 5줄 **아래**에 붙는다.
// 구조(개수·순서·형식·날짜)는 언어 무관인데 라벨만 언어별이라, 카드 하나가 항목 하나를
// 통째로 들고 있고 en/vi만 접는다(언어 탭 안에 두면 탭 전환마다 언마운트되고 구조
// 불일치를 리듀서 규율로만 막게 된다).
export function CampaignExtraScheduleFields({
  value,
  onChange,
  disabled = false,
}: {
  value: ExtraScheduleRow[];
  onChange: (next: ExtraScheduleRow[]) => void;
  disabled?: boolean;
}) {
  // 인덱스가 아니라 id로 갱신한다 — DnD로 순서가 바뀌므로 인덱스는 신뢰할 수 없다.
  const patch = (id: string, next: Partial<ExtraScheduleRow>) =>
    onChange(value.map((r) => (r.id === id ? { ...r, ...next } : r)));

  const full = value.length >= CAMPAIGN_EXTRA_SCHEDULE_MAX;

  return (
    <div className="border-border space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>일정 정보 추가 필드</Label>
        <span className="text-muted-foreground text-xs tabular-nums">
          {value.length} / {CAMPAIGN_EXTRA_SCHEDULE_MAX}개
        </span>
      </div>
      <p className="text-muted-foreground text-xs">
        신청기간·발표일 같은 고정 항목 <b>아래</b>에 순서대로 표시됩니다. 표시 전용이라 여기 적은
        날짜가 모집 마감이나 정렬에 영향을 주지는 않습니다.
      </p>

      <SortableFieldList items={value} onReorder={onChange} disabled={disabled}>
        {(row, index) => (
          <SortableFieldCard
            key={row.id}
            id={row.id}
            title={`추가 일정 ${index + 1}`}
            disabled={disabled}
            onRemove={() => onChange(value.filter((r) => r.id !== row.id))}
            removeLabel={`추가 일정 ${index + 1} 삭제`}
            confirmRemove={!isCampaignExtraScheduleBlank(row)}
          >
            <div className="grid gap-3 sm:grid-cols-[9rem_1fr_1fr]">
              <div className="space-y-1">
                <Label htmlFor={`${row.id}-kind`} className="text-xs">
                  형식
                </Label>
                <Select
                  value={row.kind}
                  disabled={disabled}
                  onValueChange={(v) => patch(row.id, { kind: v as CampaignExtraScheduleKind })}
                >
                  <SelectTrigger id={`${row.id}-kind`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXTRA_SCHEDULE_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {EXTRA_SCHEDULE_KIND_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor={`${row.id}-startAt`} className="text-xs">
                  {row.kind === 'range' ? '시작일 *' : '날짜 *'}
                </Label>
                <DatePicker
                  id={`${row.id}-startAt`}
                  value={row.startAt}
                  disabled={disabled}
                  placeholder="날짜 선택"
                  onChange={(v) => patch(row.id, { startAt: v })}
                />
              </div>

              {/* 형식 전환은 접기가 아니라 조건부 렌더다 — 상시모집 접기는 "체크를 풀면
                  돌아온다"는 성격이지만, 여긴 형식 자체가 바뀌는 것이라 종료일 입력이
                  남아 있으면 오히려 혼란스럽다. 값은 state에 남아 되돌리면 복원된다. */}
              {row.kind === 'range' && (
                <div className="space-y-1">
                  <Label htmlFor={`${row.id}-endAt`} className="text-xs">
                    종료일 *
                  </Label>
                  <DatePicker
                    id={`${row.id}-endAt`}
                    value={row.endAt}
                    disabled={disabled}
                    placeholder="날짜 선택"
                    // 애초에 역전을 못 고르게 한다 — 서버도 같은 규칙을 재검증한다.
                    fromDate={row.startAt || undefined}
                    onChange={(v) => patch(row.id, { endAt: v })}
                  />
                </div>
              )}
            </div>

            <ExtraFieldLocaleInputs
              locales={['ko']}
              idPrefix={row.id}
              label={row.label}
              onLabelChange={(label) => patch(row.id, { label })}
              disabled={disabled}
            />

            <CollapsibleSection
              value={`${row.id}-translations`}
              title={
                hasTranslation(row.label)
                  ? '영어 · 베트남어 (입력됨)'
                  : '영어 · 베트남어 (미입력 — 한국어로 표시됩니다)'
              }
            >
              <div className="space-y-3">
                <ExtraFieldLocaleInputs
                  locales={LOCALES.filter((l) => l !== 'ko')}
                  idPrefix={row.id}
                  label={row.label}
                  onLabelChange={(label) => patch(row.id, { label })}
                  disabled={disabled}
                />
              </div>
            </CollapsibleSection>
          </SortableFieldCard>
        )}
      </SortableFieldList>

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || full}
        onClick={() => onChange([...value, emptyRow(crypto.randomUUID())])}
      >
        <Plus className="mr-1 h-4 w-4" />
        일정 필드 추가
      </Button>
    </div>
  );
}
