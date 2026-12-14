'use client';

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, X } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/utils';

// 세로 정렬 리스트의 DnD 배선을 전담한다. SortableImageField가 같은 라이브러리를 쓰지만
// 그쪽은 이미지 업로드에 강결합돼 있어 재사용할 수 없어서, 배선만 이리로 옮겨 왔다.
//
// 이미지 그리드와 다른 점 둘:
//   · strategy가 verticalListSortingStrategy (그쪽은 그리드라 rectSortingStrategy)
//   · **드래그 핸들이 카드 전체가 아니라 헤더 바뿐이다.** 이미지 카드는 안에 삭제
//     버튼 하나뿐이라 카드 전체를 핸들로 쓸 수 있었지만, 여기 카드에는 Select ·
//     DatePicker(Popover) · Input · Accordion이 들어간다. touch-none을 카드 전체에
//     걸면 모바일에서 카드 위 스크롤도 죽는다.
export function SortableFieldList<T extends { id: string }>({
  items,
  onReorder,
  disabled = false,
  children,
}: {
  items: readonly T[];
  // 재정렬 전용 — 추가·삭제·수정은 호출부가 한다.
  onReorder: (next: T[]) => void;
  disabled?: boolean;
  // 각 항목의 카드. SortableFieldCard를 반환해야 한다.
  children: (item: T, index: number) => ReactNode;
}) {
  // 4px 이동 전에는 드래그로 치지 않는다 — 카드 안의 버튼·셀렉트 클릭이 드래그로
  // 먹히는 걸 막는다(SortableImageField와 같은 이유이고, 여기선 컨트롤이 더 많아
  // 더 중요하다).
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = items.findIndex((i) => i.id === active.id);
    const to = items.findIndex((i) => i.id === over.id);
    if (from < 0 || to < 0) return;
    onReorder(arrayMove([...items], from, to));
  };

  if (items.length === 0) return null;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext
        items={items.map((i) => i.id)}
        strategy={verticalListSortingStrategy}
        disabled={disabled}
      >
        <ul className="flex flex-col gap-3">{items.map((item, index) => children(item, index))}</ul>
      </SortableContext>
    </DndContext>
  );
}

// 카드 껍데기 — 헤더 바(드래그 핸들 + 제목 + 삭제)와 본문 슬롯.
// 핸들을 헤더로 격리하는 규칙이 여기서 강제된다.
export function SortableFieldCard({
  id,
  title,
  disabled = false,
  onRemove,
  removeLabel,
  confirmRemove = true,
  actions,
  children,
}: {
  id: string;
  // '추가 일정 1' — 검증 에러 문구의 행 번호와 일치해야 관리자가 찾아간다.
  title: string;
  disabled?: boolean;
  onRemove: () => void;
  removeLabel: string;
  // 삭제 전에 되물을지. **기본이 true**다 — 카드 하나에 ko/en/vi 라벨·설명·선택지가
  // 다 들어 있어서 잘못 누르면 한 번에 사라지고, 캠페인을 저장하기 전이라 되돌릴
  // 방법도 없다. 호출부가 "아직 아무것도 안 채운 행"을 알면 false로 넘겨 방금 추가한
  // 빈 카드는 바로 지우게 한다(빈 행에는 잃을 게 없다).
  confirmRemove?: boolean;
  // 삭제 버튼 왼쪽에 붙는 추가 컨트롤(예: 편집/완료 토글).
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'border-border bg-background rounded-md border',
        isDragging && 'z-10 opacity-80 shadow-lg',
      )}
    >
      <div className="border-border flex items-center justify-between gap-2 border-b px-3 py-2">
        {/* 이 영역만 드래그 핸들이다 — 아래 본문에는 입력 컨트롤이 들어간다. */}
        <div
          {...attributes}
          {...listeners}
          className={cn(
            'text-muted-foreground flex min-w-0 flex-1 touch-none items-center gap-2 text-sm font-medium',
            disabled ? 'cursor-default' : 'cursor-grab active:cursor-grabbing',
          )}
        >
          <GripVertical className="h-4 w-4 shrink-0" />
          <span className="truncate">{title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          {confirmRemove ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={removeLabel}
                  className="h-7 w-7 p-0"
                >
                  <X className="h-4 w-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{title}을(를) 삭제하시겠습니까?</AlertDialogTitle>
                  <AlertDialogDescription>
                    입력한 내용(다른 언어 번역 포함)이 함께 사라집니다. 되돌릴 수 없습니다.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>취소</AlertDialogCancel>
                  <AlertDialogAction onClick={onRemove}>삭제</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onRemove}
              disabled={disabled}
              aria-label={removeLabel}
              className="h-7 w-7 p-0"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
      <div className="space-y-3 p-3">{children}</div>
    </li>
  );
}
