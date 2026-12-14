'use client';

import { Plus, Save, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useOptimistic, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/components/ui/utils';
import {
  createDefaultFaqCategoriesAction,
  createFaqCategoryAction,
  deleteFaqCategoryAction,
  renameFaqCategoryAction,
  reorderFaqCategoriesAction,
  type FaqCategoryActionResult,
} from '@/lib/actions/faq-categories';
import { setFaqGuideEnabledAction } from '@/lib/actions/site-settings';
import { DEFAULT_FAQ_CATEGORY_NAMES, FAQ_GUIDE_ETC_LABEL, type FaqCategory } from '@/lib/domain';

import { DragHandle, SortableRows, useSortableRow } from './SortableRows';

// /admin/faqs 상단의 「메인페이지 이용 안내 위젯」 설정 — 노출 토글과 대분류 관리.
// 대분류는 위젯 첫 화면의 버튼 목록이고, 순서는 끌어서 바꾸면 바로 저장된다. 이름은
// 행마다 인라인으로 고쳐 저장한다 — 항목이 몇 개 안 되고 필드도 하나뿐이라 별도 등록
// 페이지를 두지 않는다.
export function AdminFaqGuideSettings({
  enabled,
  categories,
}: {
  enabled: boolean;
  categories: FaqCategory[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Both hold the new value until the action's revalidated props arrive, and
  // fall back to the server value on its own if the action fails.
  const [optimisticEnabled, setOptimisticEnabled] = useOptimistic(enabled);
  const [ordered, setOrdered] = useOptimistic(categories);
  const [newName, setNewName] = useState('');

  const run = (
    action: () => Promise<FaqCategoryActionResult>,
    success: string | null,
    after?: () => void,
  ) => {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (success) toast.success(success);
      after?.();
      router.refresh();
    });
  };

  const onToggle = (next: boolean) => {
    startTransition(async () => {
      setOptimisticEnabled(next);
      const result = await setFaqGuideEnabledAction(next);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(next ? '위젯을 노출합니다.' : '위젯을 숨겼습니다.');
      router.refresh();
    });
  };

  const onReorder = (next: FaqCategory[]) => {
    startTransition(async () => {
      setOrdered(next);
      const result = await reorderFaqCategoriesAction(next.map((c) => c.id));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      router.refresh();
    });
  };

  const onAdd = (e: React.FormEvent) => {
    e.preventDefault();
    run(
      () => createFaqCategoryAction(newName),
      '대분류가 추가되었습니다.',
      () => setNewName(''),
    );
  };

  const onDelete = (c: FaqCategory) => {
    const note =
      c.faqCount > 0
        ? `\n이 대분류의 질문 ${c.faqCount}건은 삭제되지 않고 '${FAQ_GUIDE_ETC_LABEL}'로 옮겨집니다.`
        : '';
    if (!confirm(`대분류 "${c.name}"을(를) 삭제하시겠습니까?${note}`)) return;
    run(() => deleteFaqCategoryAction(c.id), '대분류가 삭제되었습니다.');
  };

  return (
    <section className="border-border mb-8 rounded-md border p-4">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold">메인페이지 이용 안내 위젯</h3>
          <p className="text-muted-foreground mt-1 text-xs">
            끄면 고객에게 보이지 않습니다. 관리자 계정에는 계속 보입니다.
          </p>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm">
          <span className={optimisticEnabled ? 'font-medium' : 'text-muted-foreground'}>
            {optimisticEnabled ? '노출 중' : '숨김'}
          </span>
          <Switch
            checked={optimisticEnabled}
            onCheckedChange={onToggle}
            disabled={pending}
            aria-label="이용 안내 위젯 노출"
          />
        </label>
      </div>

      <h4 className="text-sm font-semibold">대분류</h4>
      <p className="text-muted-foreground mt-1 mb-3 text-xs">
        위젯 첫 화면에 이 순서대로 나옵니다. 공개 질문이 없는 대분류는 표시되지 않고, 대분류를
        정하지 않은 질문은 맨 아래 &apos;{FAQ_GUIDE_ETC_LABEL}&apos;로 묶입니다.
      </p>

      {ordered.length === 0 ? (
        <div className="border-border text-muted-foreground mb-3 flex flex-col items-start gap-2 rounded-md border border-dashed p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span>등록된 대분류가 없습니다.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => run(createDefaultFaqCategoriesAction, '기본 대분류를 만들었습니다.')}
          >
            기본 대분류 만들기 ({DEFAULT_FAQ_CATEGORY_NAMES.join(', ')})
          </Button>
        </div>
      ) : (
        <SortableRows items={ordered} onReorder={onReorder} disabled={pending}>
          <ul className="mb-3 space-y-2">
            {ordered.map((c) => (
              <CategoryRow
                // Remount on server refresh so the input picks up the saved name.
                key={`${c.id}:${c.name}`}
                category={c}
                pending={pending}
                onRename={(name) =>
                  run(() => renameFaqCategoryAction(c.id, name), '대분류가 저장되었습니다.')
                }
                onDelete={() => onDelete(c)}
              />
            ))}
          </ul>
        </SortableRows>
      )}

      <form onSubmit={onAdd} className="flex gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="새 대분류 이름"
          maxLength={30}
          className="max-w-xs"
          aria-label="새 대분류 이름"
        />
        <Button type="submit" size="sm" disabled={pending || !newName.trim()}>
          <Plus className="mr-1 h-4 w-4" />
          대분류 추가
        </Button>
      </form>
    </section>
  );
}

function CategoryRow({
  category,
  pending,
  onRename,
  onDelete,
}: {
  category: FaqCategory;
  pending: boolean;
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  const { setNodeRef, style, isDragging, handleProps } = useSortableRow(category.id);
  const [name, setName] = useState(category.name);
  const dirty = name.trim() !== category.name;

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn('flex items-center gap-2 rounded-md', isDragging && 'bg-background shadow-lg')}
    >
      <DragHandle
        handleProps={handleProps}
        label={`${category.name} 순서 이동`}
        disabled={pending}
      />
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={30}
        className="max-w-xs flex-1"
        aria-label={`${category.name} 이름`}
      />
      <span className="text-muted-foreground w-16 shrink-0 text-xs">
        질문 {category.faqCount}건
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending || !dirty || !name.trim()}
        onClick={() => onRename(name)}
      >
        <Save className="mr-1 h-4 w-4" />
        저장
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onDelete}>
        <Trash2 className="mr-1 h-4 w-4" />
        삭제
      </Button>
    </li>
  );
}
