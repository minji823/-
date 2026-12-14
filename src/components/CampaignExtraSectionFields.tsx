'use client';

import { Plus } from 'lucide-react';

import { CollapsibleSection } from '@/components/CollapsibleSection';
import { ExtraFieldLocaleInputs } from '@/components/ExtraFieldLocaleInputs';
import { SortableFieldCard, SortableFieldList } from '@/components/SortableFieldList';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CAMPAIGN_EXTRA_SECTION_MAX,
  EXTRA_SECTION_KIND_LABEL,
  EXTRA_SECTION_KINDS,
  isCampaignExtraSectionBlank,
  type CampaignExtraSectionInput,
  type CampaignExtraSectionKind,
} from '@/lib/domain';
import { EMPTY_LOCALIZED_TEXT, LOCALES, type LocalizedText } from '@/lib/i18n/config';

// 폼 로컬 행 — 저장 형태에는 id가 없다. CampaignExtraScheduleFields와 같은 이유.
export type ExtraSectionRow = CampaignExtraSectionInput & { id: string };

// 프리필용 결정적 id — useState 초기화에서 crypto.randomUUID()를 쓰면 SSR 하이드레이션
// mismatch가 난다(id가 DOM 속성으로 들어간다).
export const extraSectionRowId = (index: number) => `extra-section-${index}`;

const emptyRow = (id: string): ExtraSectionRow => ({
  id,
  kind: 'textarea',
  label: { ...EMPTY_LOCALIZED_TEXT },
  value: { ...EMPTY_LOCALIZED_TEXT },
});

const hasTranslation = (label: LocalizedText, value: LocalizedText) =>
  !!label.en?.trim() || !!label.vi?.trim() || !!value.en?.trim() || !!value.vi?.trim();

// 텍스트 컨텐츠 추가 필드 — 상세 페이지 본문의 고정 섹션 전부 **아래**에 붙는다.
// 리치텍스트가 아니라 평문이다(표시 전용이라 서식이 필요 없고, BlockNote는 관리자가
// N개 자유 정의하는 필드에 붙이기엔 무겁다).
export function CampaignExtraSectionFields({
  value,
  onChange,
  disabled = false,
}: {
  value: ExtraSectionRow[];
  onChange: (next: ExtraSectionRow[]) => void;
  disabled?: boolean;
}) {
  const patch = (id: string, next: Partial<ExtraSectionRow>) =>
    onChange(value.map((r) => (r.id === id ? { ...r, ...next } : r)));

  const full = value.length >= CAMPAIGN_EXTRA_SECTION_MAX;

  return (
    <div className="border-border space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label>텍스트 컨텐츠 추가 필드</Label>
        <span className="text-muted-foreground text-xs tabular-nums">
          {value.length} / {CAMPAIGN_EXTRA_SECTION_MAX}개
        </span>
      </div>
      <p className="text-muted-foreground text-xs">
        콘텐츠 가이드·유의사항 같은 고정 섹션 <b>아래</b>에 순서대로 표시됩니다. 서식 없는 평문이며
        줄바꿈만 유지됩니다. 여기 적은 내용은 캠페인 <b>검색 대상이 아닙니다</b>.
      </p>

      <SortableFieldList items={value} onReorder={onChange} disabled={disabled}>
        {(row, index) => (
          <SortableFieldCard
            key={row.id}
            id={row.id}
            title={`추가 섹션 ${index + 1}`}
            disabled={disabled}
            onRemove={() => onChange(value.filter((r) => r.id !== row.id))}
            removeLabel={`추가 섹션 ${index + 1} 삭제`}
            confirmRemove={!isCampaignExtraSectionBlank(row)}
          >
            <div className="space-y-1 sm:max-w-48">
              <Label htmlFor={`${row.id}-kind`} className="text-xs">
                형식
              </Label>
              <Select
                value={row.kind}
                disabled={disabled}
                onValueChange={(v) => patch(row.id, { kind: v as CampaignExtraSectionKind })}
              >
                <SelectTrigger id={`${row.id}-kind`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXTRA_SECTION_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {EXTRA_SECTION_KIND_LABEL[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <ExtraFieldLocaleInputs
              locales={['ko']}
              idPrefix={row.id}
              label={row.label}
              onLabelChange={(label) => patch(row.id, { label })}
              value={row.value}
              onValueChange={(v) => patch(row.id, { value: v })}
              valueKind={row.kind}
              disabled={disabled}
            />

            <CollapsibleSection
              value={`${row.id}-translations`}
              title={
                hasTranslation(row.label, row.value)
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
                  value={row.value}
                  onValueChange={(v) => patch(row.id, { value: v })}
                  valueKind={row.kind}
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
        텍스트 필드 추가
      </Button>
    </div>
  );
}
