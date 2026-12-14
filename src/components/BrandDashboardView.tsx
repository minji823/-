'use client';

import { Clock, Eye, Plus, ShieldCheck, Users } from 'lucide-react';
import Link from 'next/link';
import { useTransition } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toggleCampaignVisibilityAction } from '@/lib/actions/campaigns';
import {
  CAMPAIGN_STATUS_LABEL,
  CAMPAIGN_TYPE_LABEL,
  CITY_LABEL,
  THEME_LABEL,
  type CampaignStatus,
} from '@/lib/domain';
import type { BrandDashboardData } from '@/lib/queries/brand';

const STATUS_BADGE_VARIANT: Record<
  CampaignStatus,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  pending_review: 'outline',
  active: 'default',
  closed: 'secondary',
  rejected: 'destructive',
};

export function BrandDashboardView({ data }: { data: BrandDashboardData }) {
  const { brand, campaigns } = data;
  const [pending, startTransition] = useTransition();

  const toggleVisibility = (campaignId: string, next: boolean) => {
    startTransition(async () => {
      const result = await toggleCampaignVisibilityAction(campaignId, next);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(next ? '캠페인을 공개했습니다.' : '캠페인을 비공개로 전환했습니다.');
    });
  };

  if (!brand) return null;

  return (
    <div className="container mx-auto space-y-6 px-4 py-8">
      <div className="bg-muted/40 flex items-start gap-3 rounded-lg border border-dashed p-4">
        <Clock className="text-muted-foreground mt-0.5 h-5 w-5" />
        <div className="text-sm">
          <p className="font-medium">입점사 기능은 일부 준비 중입니다</p>
          <p className="text-muted-foreground">
            자사 캠페인 목록은 보실 수 있지만, 새 캠페인 등록·지원자 관리 기능은 곧 제공될
            예정입니다. 관리자가 캠페인을 대신 등록해드릴 수 있습니다.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="mb-2">{brand.businessName}</h2>
          <div className="flex items-center gap-2">
            <Badge className="bg-success">
              <ShieldCheck className="mr-1 h-3 w-3" />
              활성
            </Badge>
            <span className="text-muted-foreground text-sm">
              자사 캠페인 현황을 확인하실 수 있습니다.
            </span>
          </div>
        </div>
        <Button asChild>
          <Link href="/brand/campaigns/new">
            <Plus className="mr-2 h-4 w-4" />새 캠페인 만들기
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>자사 캠페인</CardTitle>
          <CardDescription>
            관리자 승인을 거친 후 모집이 시작됩니다. 거절된 캠페인은 수정 후 재제출할 수 있습니다.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>제목</TableHead>
                <TableHead>유형</TableHead>
                <TableHead>상태</TableHead>
                <TableHead>노출</TableHead>
                <TableHead>지원자</TableHead>
                <TableHead>모집 현황</TableHead>
                <TableHead>마감일</TableHead>
                <TableHead className="text-right">작업</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaigns.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.title}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{CAMPAIGN_TYPE_LABEL[c.campaignType]}</Badge>
                    <Badge variant="outline">{CITY_LABEL[c.city]}</Badge>
                    <Badge variant="outline">{THEME_LABEL[c.theme]}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_BADGE_VARIANT[c.status]}>
                      {CAMPAIGN_STATUS_LABEL[c.status]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {c.status === 'active' || c.status === 'closed' ? (
                      <Switch
                        checked={c.isVisible}
                        disabled={pending}
                        onCheckedChange={(v) => toggleVisibility(c.id, v)}
                        aria-label={
                          c.isVisible ? '공개 중 — 클릭하여 비공개' : '비공개 — 클릭하여 공개'
                        }
                      />
                    ) : (
                      <span className="text-muted-foreground text-sm">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Users className="text-muted-foreground h-4 w-4" />
                      <span>{c.applicantCount}명</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="bg-secondary h-2 w-24 overflow-hidden rounded-full">
                        <div
                          className="bg-primary h-full"
                          style={{
                            width: `${
                              c.totalSpots > 0
                                ? Math.min(100, (c.selectedCount / c.totalSpots) * 100)
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                      <span className="text-muted-foreground text-sm">
                        {c.selectedCount}/{c.totalSpots}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>{c.isAlwaysOpen ? '상시모집' : c.applicationEndAt}</TableCell>
                  <TableCell className="text-right">
                    {c.status === 'active' || c.status === 'closed' ? (
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/brand/applicants/${c.id}`}>
                          <Eye className="mr-1 h-4 w-4" />
                          지원자 관리
                        </Link>
                      </Button>
                    ) : (
                      <span className="text-muted-foreground text-sm">-</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {campaigns.length === 0 && (
            <div className="text-muted-foreground py-12 text-center">
              아직 등록된 캠페인이 없습니다.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
