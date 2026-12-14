'use client';

import { Eye, Pencil, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import {
  emptyExtraApplicationFieldRow,
  ExtraApplicationFieldEditor,
  type ExtraApplicationFieldRow,
} from '@/components/CampaignExtraApplicationFields';
import { ExtraAnswerFields } from '@/components/ExtraAnswerFields';
import { SortableFieldCard, SortableFieldList } from '@/components/SortableFieldList';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  extraAnswerDrafts,
  isExtraApplicationFieldBlank,
  toExtraApplicationFields,
} from '@/lib/domain';
import { DEFAULT_LOCALE } from '@/lib/i18n/config';

// 관리자가 커스텀 필드를 만드는 카드 목록. **신청 폼 편집기와 확정 정보 편집기가
// 공유한다** — 두 빌더의 진짜 중복이 여기이고, 복제하면 hydration 규칙(uuid는 클릭
// 핸들러에서만)이나 "라벨이 비면 편집 강제" 같은 미묘한 것이 두 벌로 갈라진다.
//
// 각 빌더는 이 목록을 자기 화면의 "필드가 놓일 자리"에 슬롯으로 끼운다.
export function ExtraFieldCardList({
  value,
  onChange,
  max,
  titlePrefix,
  addLabel,
  heading,
  hint,
  disabled = false,
}: {
  value: ExtraApplicationFieldRow[];
  onChange: (next: ExtraApplicationFieldRow[]) => void;
  max: number;
  // 카드 제목과 삭제 버튼의 aria-label에 쓴다 (`추가 질문 1`, `확정 항목 1`).
  titlePrefix: string;
  addLabel: string;
  heading: string;
  hint: ReactNode;
  disabled?: boolean;
}) {
  // 편집기가 펼쳐진 질문들. **창을 열면 전부 편집 상태로 시작한다** — 이 창에 들어오는
  // 이유가 편집이고, 미리보기는 "지금 어떻게 보이나" 확인할 때 잠깐 누르는 용도다.
  // 창을 닫으면 Radix가 내용을 언마운트하므로 다음에 열 때 다시 전부 편집 상태가 된다.
  //
  // 하나만 열리게 하지 않는 이유: 두 개를 잇달아 추가하면 앞의 것이 비어 있는 채로
  // 닫혀 버린다. 여러 개가 동시에 열려도 무해하다.
  const [editing, setEditing] = useState<ReadonlySet<string>>(
    () => new Set(value.map((r) => r.id)),
  );

  const toggleEditing = (id: string) =>
    setEditing((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const remove = (id: string) => {
    onChange(value.filter((r) => r.id !== id));
    setEditing((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const add = () => {
    // **crypto.randomUUID()는 클릭 핸들러에서만.** id가 DOM id/htmlFor로 들어가므로
    // 렌더 중에 만들면 SSR↔하이드레이션 mismatch가 난다.
    const row = emptyExtraApplicationFieldRow(crypto.randomUUID());
    onChange([...value, row]);
    // 새 질문은 비어 있으니 편집기를 열어 둔다 — 닫힌 채로는 채울 방법이 없다.
    setEditing((prev) => new Set(prev).add(row.id));
  };

  const full = value.length >= max;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Label>{heading}</Label>
          <p className="text-muted-foreground mt-1 text-xs">{hint}</p>
        </div>
        <span className="text-muted-foreground text-xs tabular-nums">
          {value.length} / {max}개
        </span>
      </div>

      <SortableFieldList items={value} onReorder={onChange} disabled={disabled}>
        {(row, index) => {
          // 라벨이 비어 있으면 보여줄 게 없으므로 편집기를 강제로 연다 — 갓 추가한
          // 질문을 접어 두면 빈 칸만 남는다.
          const isEditing = editing.has(row.id) || !row.label.ko.trim();
          // 미리보기는 신청자가 보는 것과 같은 컴포넌트다. 한 개짜리 배열을 넘겨
          // 카드마다 컨트롤을 끼울 수 있게 한다.
          const previewFields = isEditing ? [] : toExtraApplicationFields([row]);

          return (
            <SortableFieldCard
              key={row.id}
              id={row.id}
              title={`${titlePrefix} ${index + 1}`}
              disabled={disabled}
              onRemove={() => remove(row.id)}
              removeLabel={`${titlePrefix} ${index + 1} 삭제`}
              // 방금 [추가]를 누른 빈 카드는 되묻지 않는다 — 잃을 내용이 없다.
              confirmRemove={!isExtraApplicationFieldBlank(row)}
              actions={
                <Button
                  type="button"
                  variant={isEditing ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-7 px-2"
                  disabled={disabled || !row.label.ko.trim()}
                  onClick={() => toggleEditing(row.id)}
                >
                  {isEditing ? (
                    <>
                      <Eye className="mr-1 h-3.5 w-3.5" />
                      미리보기
                    </>
                  ) : (
                    <>
                      <Pencil className="mr-1 h-3.5 w-3.5" />
                      편집
                    </>
                  )}
                </Button>
              }
            >
              {isEditing ? (
                <ExtraApplicationFieldEditor
                  row={row}
                  onChange={(next) => onChange(value.map((r) => (r.id === row.id ? next : r)))}
                  disabled={disabled}
                />
              ) : (
                // **disabled가 파일 첨부의 실제 업로드를 막는 유일한 장치다** —
                // 여기를 풀면 어드민 미리보기에서 파일이 진짜로 올라간다.
                <ExtraAnswerFields
                  fields={previewFields}
                  drafts={extraAnswerDrafts(previewFields)}
                  onChange={() => {}}
                  locale={DEFAULT_LOCALE}
                  disabled
                  idPrefix={`preview-${row.id}`}
                />
              )}
            </SortableFieldCard>
          );
        }}
      </SortableFieldList>

      <Button type="button" variant="outline" onClick={add} disabled={disabled || full}>
        <Plus className="mr-1 h-4 w-4" />
        {addLabel}
      </Button>
    </div>
  );
}
