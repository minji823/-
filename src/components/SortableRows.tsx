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
import { GripVertical } from 'lucide-react';
import { useId, type CSSProperties, type ReactNode } from 'react';

import { cn } from '@/components/ui/utils';

// One-line sortable rows (table rows, compact list items) — the DnD wiring of
// SortableFieldList without its card shell, which only fits tall form cards.
// Each row calls useSortableRow and puts <DragHandle> somewhere inside it; only
// the handle starts a drag, so inputs and buttons in the row keep working.
// Wrap it around the whole <table>/<ul>, not inside: DndContext renders hidden
// accessibility <div>s in place, which aren't valid children of <tbody>/<ul>.
export function SortableRows<T extends { id: string }>({
  items,
  onReorder,
  disabled = false,
  children,
}: {
  items: readonly T[];
  onReorder: (next: T[]) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  // DndContext numbers its accessibility ids with a module counter, which
  // drifts between server and client once a page has two contexts — a
  // hydration mismatch. useId is stable across both.
  const id = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = items.findIndex((i) => i.id === active.id);
    const to = items.findIndex((i) => i.id === over.id);
    if (from < 0 || to < 0) return;
    onReorder(arrayMove([...items], from, to));
  };

  return (
    <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext
        items={items.map((i) => i.id)}
        strategy={verticalListSortingStrategy}
        disabled={disabled}
      >
        {children}
      </SortableContext>
    </DndContext>
  );
}

export function useSortableRow(id: string) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  // Translate, not Transform: a scaled <tr> squashes its cells while dragging.
  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    position: 'relative',
    zIndex: isDragging ? 10 : undefined,
  };
  return { setNodeRef, style, isDragging, handleProps: { ...attributes, ...listeners } };
}

export function DragHandle({
  handleProps,
  label,
  disabled = false,
}: {
  handleProps: ReturnType<typeof useSortableRow>['handleProps'];
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      {...handleProps}
      aria-label={label}
      disabled={disabled}
      className={cn(
        'text-muted-foreground flex h-8 w-6 shrink-0 touch-none items-center justify-center rounded',
        disabled
          ? 'cursor-default opacity-50'
          : 'hover:text-foreground cursor-grab active:cursor-grabbing',
      )}
    >
      <GripVertical className="h-4 w-4" />
    </button>
  );
}
