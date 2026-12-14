'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useOptimistic, useTransition } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/components/ui/utils';
import { deleteFaqAction, reorderFaqsAction } from '@/lib/actions/faqs';
import { FAQ_GUIDE_ETC_LABEL, type Faq, type FaqCategory } from '@/lib/domain';

import { AdminFaqGuideSettings } from './AdminFaqGuideSettings';
import { DragHandle, SortableRows, useSortableRow } from './SortableRows';

export function AdminFaqsView({
  faqs,
  categories,
  faqGuideEnabled,
}: {
  faqs: Faq[];
  categories: FaqCategory[];
  faqGuideEnabled: boolean;
}) {
  const router = useRouter();
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const [pending, startTransition] = useTransition();
  // Holds the dropped order until the action's revalidated props arrive.
  const [ordered, setOrdered] = useOptimistic(faqs);

  const onReorder = (next: Faq[]) => {
    startTransition(async () => {
      setOrdered(next);
      const result = await reorderFaqsAction(next.map((f) => f.id));
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      router.refresh();
    });
  };

  const onDelete = (id: string, question: string) => {
    if (!confirm(`FAQ "${question}"을(를) 삭제하시겠습니까?`)) return;
    startTransition(async () => {
      const result = await deleteFaqAction(id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('FAQ가 삭제되었습니다.');
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h2 className="mb-2">FAQ 관리</h2>
          <p className="text-muted-foreground text-sm">총 {faqs.length}건</p>
        </div>
        <Button asChild>
          <Link href="/admin/faqs/new">
            <Plus className="mr-1 h-4 w-4" />
            FAQ 등록
          </Link>
        </Button>
      </div>

      <AdminFaqGuideSettings enabled={faqGuideEnabled} categories={categories} />

      <div className="border-border rounded-md border">
        <SortableRows items={ordered} onReorder={onReorder} disabled={pending}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10" aria-label="순서" />
                <TableHead className="w-24">게시</TableHead>
                <TableHead className="w-36">대분류</TableHead>
                <TableHead>질문</TableHead>
                <TableHead className="w-40 text-right">관리</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordered.map((faq) => (
                <FaqRow
                  key={faq.id}
                  faq={faq}
                  categoryName={(faq.categoryId && categoryName.get(faq.categoryId)) || null}
                  pending={pending}
                  onDelete={() => onDelete(faq.id, faq.question)}
                />
              ))}
            </TableBody>
          </Table>
        </SortableRows>
        {faqs.length === 0 && (
          <div className="text-muted-foreground py-16 text-center text-sm">
            등록된 FAQ가 없습니다.
          </div>
        )}
      </div>
    </div>
  );
}

function FaqRow({
  faq,
  categoryName,
  pending,
  onDelete,
}: {
  faq: Faq;
  categoryName: string | null;
  pending: boolean;
  onDelete: () => void;
}) {
  const { setNodeRef, style, isDragging, handleProps } = useSortableRow(faq.id);

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={cn(isDragging && 'bg-background shadow-lg')}
    >
      <TableCell className="py-1">
        <DragHandle
          handleProps={handleProps}
          label={`${faq.question} 순서 이동`}
          disabled={pending}
        />
      </TableCell>
      <TableCell>
        {faq.isPublished ? (
          <Badge variant="secondary">게시 중</Badge>
        ) : (
          <Badge variant="outline">비공개</Badge>
        )}
      </TableCell>
      <TableCell className="text-sm">
        {categoryName ?? <span className="text-muted-foreground">{FAQ_GUIDE_ETC_LABEL}</span>}
      </TableCell>
      <TableCell className="font-medium">{faq.question}</TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Button asChild variant="ghost" size="sm">
            <Link href={`/admin/faqs/${faq.id}/edit`}>
              <Pencil className="mr-1 h-4 w-4" />
              수정
            </Link>
          </Button>
          <Button variant="ghost" size="sm" onClick={onDelete} disabled={pending}>
            <Trash2 className="mr-1 h-4 w-4" />
            삭제
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
