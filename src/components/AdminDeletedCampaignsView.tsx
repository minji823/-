'use client';

import { ArrowLeft, Clipboard, Eye, RotateCcw, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { restoreCampaignAction } from '@/lib/actions/campaigns';
import {
  CAMPAIGN_STATUS_LABEL,
  campaignTypeAdminLabel,
  CITY_LABEL,
  THEME_LABEL,
} from '@/lib/domain';
import type { DeletedCampaignRow } from '@/lib/queries/admin-campaigns';

export function AdminDeletedCampaignsView({ campaigns }: { campaigns: DeletedCampaignRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const onRestore = (id: string, title: string) => {
    if (!confirm(`캠페인 "${title}"을(를) 복원하시겠습니까?\n삭제 전 상태로 다시 노출됩니다.`)) {
      return;
    }
    startTransition(async () => {
      const result = await restoreCampaignAction(id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('캠페인이 복원되었습니다.');
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto space-y-6 px-4 py-8">
      <Button asChild variant="ghost" size="sm">
        <Link href="/admin/campaigns">
          <ArrowLeft className="mr-2 h-4 w-4" />
          캠페인 목록으로 돌아가기
        </Link>
      </Button>

      <div>
        <h2 className="mb-2">삭제된 캠페인</h2>
        <p className="text-muted-foreground text-sm">
          삭제된 캠페인은 모든 노출 화면에서 숨겨집니다. 신청 내역은 보관되며, 복원하면 삭제 전
          상태로 되돌아갑니다.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>삭제 목록 ({campaigns.length})</CardTitle>
          <CardDescription>삭제일이 최근인 순서로 표시됩니다.</CardDescription>
        </CardHeader>
        <CardContent>
          {campaigns.length === 0 ? (
            <div className="text-muted-foreground py-12 text-center">삭제된 캠페인이 없습니다.</div>
          ) : (
            <Table className="min-w-[900px] table-fixed">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[90px]">캠페인 타입</TableHead>
                  <TableHead className="w-[90px]">지역</TableHead>
                  <TableHead className="w-[240px]">캠페인 제목</TableHead>
                  <TableHead className="w-[110px]">테마</TableHead>
                  <TableHead className="w-[90px]">상태</TableHead>
                  <TableHead className="w-[80px]">지원자</TableHead>
                  <TableHead className="w-[110px]">삭제일</TableHead>
                  <TableHead className="w-[260px] text-right">작업</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Badge variant="outline" className="whitespace-nowrap">
                        {campaignTypeAdminLabel(c.campaignType, c.paidArticleKind)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{CITY_LABEL[c.city]}</Badge>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/admin/campaigns/${c.id}/view`}
                        className="hover:text-primary block truncate font-medium hover:underline"
                      >
                        {c.title}
                      </Link>
                      <div className="text-muted-foreground mt-0.5 truncate text-xs">
                        {c.brandName ?? '내부 진행'}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{THEME_LABEL[c.theme]}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{CAMPAIGN_STATUS_LABEL[c.status]}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Users className="text-muted-foreground h-4 w-4" />
                        <span>{c.applicantCount}명</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">{c.deletedAt}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/admin/campaigns/${c.id}/view`}>
                            <Eye className="mr-1 h-4 w-4" />
                            상세
                          </Link>
                        </Button>
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/admin/applicants/${c.id}`}>
                            <Clipboard className="mr-1 h-4 w-4" />
                            지원내역
                          </Link>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={pending}
                          onClick={() => onRestore(c.id, c.title)}
                        >
                          <RotateCcw className="mr-1 h-4 w-4" />
                          복원
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
