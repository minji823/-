'use client';

import { Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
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
import { deleteNoticeAction } from '@/lib/actions/notices';
import type { Notice } from '@/lib/domain';

export function AdminNoticesView({ notices }: { notices: Notice[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const onDelete = (id: string, title: string) => {
    if (!confirm(`공지사항 "${title}"을(를) 삭제하시겠습니까?`)) return;
    startTransition(async () => {
      const result = await deleteNoticeAction(id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('공지사항이 삭제되었습니다.');
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h2 className="mb-2">공지사항 관리</h2>
          <p className="text-muted-foreground text-sm">총 {notices.length}건</p>
        </div>
        <Button asChild>
          <Link href="/admin/notices/new">
            <Plus className="mr-1 h-4 w-4" />
            공지 등록
          </Link>
        </Button>
      </div>

      <div className="border-border rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-24">고정</TableHead>
              <TableHead className="w-24">게시</TableHead>
              <TableHead>제목</TableHead>
              <TableHead className="w-32">등록일</TableHead>
              <TableHead className="w-40 text-right">관리</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {notices.map((notice) => (
              <TableRow key={notice.id}>
                <TableCell>
                  {notice.pinned ? (
                    <Badge variant="default">
                      <Pin className="mr-1 h-3 w-3" />
                      고정
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground text-xs">-</span>
                  )}
                </TableCell>
                <TableCell>
                  {notice.isPublished ? (
                    <Badge variant="secondary">게시 중</Badge>
                  ) : (
                    <Badge variant="outline">비공개</Badge>
                  )}
                </TableCell>
                <TableCell className="font-medium">{notice.title}</TableCell>
                <TableCell className="text-muted-foreground text-sm">
                  {notice.createdAt.slice(0, 10)}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/admin/notices/${notice.id}/edit`}>
                        <Pencil className="mr-1 h-4 w-4" />
                        수정
                      </Link>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onDelete(notice.id, notice.title)}
                      disabled={pending}
                    >
                      <Trash2 className="mr-1 h-4 w-4" />
                      삭제
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {notices.length === 0 && (
          <div className="text-muted-foreground py-16 text-center text-sm">
            등록된 공지사항이 없습니다.
          </div>
        )}
      </div>
    </div>
  );
}
