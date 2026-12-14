import { CheckCircle, ChevronRight, Clock, Plus, Users } from 'lucide-react';
import Link from 'next/link';

import { AdminStatCard } from '@/components/AdminStatCard';
import { ApplicationStatusBadge } from '@/components/ApplicationStatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { CAMPAIGN_STATUS_LABEL } from '@/lib/domain';
import type { AdminDashboardData } from '@/lib/queries/admin';

// 요약 화면. 캠페인·지원내역 전체 목록은 각각 /admin/campaigns,
// /admin/applications가 담당하고 여기서는 통계와 최근 항목만 보여준다.
// 상호작용이 없어 서버 컴포넌트로 유지한다.
export function AdminDashboardView({ data }: { data: AdminDashboardData }) {
  const { stats, recentCampaigns, recentApplications } = data;

  return (
    <div className="container mx-auto space-y-8 px-4 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="mb-2">관리자 대시보드</h2>
          <p className="text-muted-foreground">캠페인과 지원자를 한 곳에서 관리하세요</p>
        </div>
        <Button asChild>
          <Link href="/admin/campaigns/new">
            <Plus className="mr-2 h-4 w-4" />새 캠페인 만들기
          </Link>
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-5">
        <AdminStatCard label="전체 캠페인" value={stats.totalCampaigns} icon={Users} />
        <AdminStatCard label="모집 중" value={stats.activeCampaigns} icon={Clock} />
        <AdminStatCard
          label="승인 대기"
          value={stats.pendingReviewCampaigns}
          icon={Clock}
          valueClassName="text-yellow-600"
        />
        <AdminStatCard label="전체 지원자" value={stats.totalApplicants} icon={Users} />
        <AdminStatCard
          label="지원자 검토 대기"
          value={stats.pendingApplicants}
          icon={CheckCircle}
          valueClassName="text-yellow-600"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <PreviewCard title="최근 캠페인" href="/admin/campaigns">
          {recentCampaigns.length === 0 ? (
            <EmptyRow>등록된 캠페인이 없습니다.</EmptyRow>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>캠페인</TableHead>
                  <TableHead className="w-[90px]">상태</TableHead>
                  <TableHead className="w-[80px] text-right">지원자</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentCampaigns.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="max-w-0">
                      <Link
                        href={`/admin/applicants/${c.id}?from=campaigns`}
                        className="hover:text-primary block truncate font-medium hover:underline"
                      >
                        {c.title}
                      </Link>
                      <div className="text-muted-foreground truncate text-xs">
                        {c.brandName ?? '내부 진행'}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{CAMPAIGN_STATUS_LABEL[c.status]}</Badge>
                    </TableCell>
                    <TableCell className="text-right">{c.applicantCount}명</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </PreviewCard>

        <PreviewCard title="최근 지원 내역" href="/admin/applications">
          {recentApplications.length === 0 ? (
            <EmptyRow>접수된 지원이 없습니다.</EmptyRow>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[110px]">지원자</TableHead>
                  <TableHead>캠페인</TableHead>
                  <TableHead className="w-[100px]">상태</TableHead>
                  <TableHead className="w-[100px] text-right">신청일</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentApplications.map((a) => (
                  <TableRow key={a.applicationId}>
                    <TableCell className="truncate font-medium">{a.influencer.name}</TableCell>
                    <TableCell className="max-w-0">
                      <Link
                        href={`/admin/applicants/${a.campaign.id}?from=dashboard`}
                        className="hover:text-primary block truncate hover:underline"
                      >
                        {a.campaign.title}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <ApplicationStatusBadge status={a.status} />
                    </TableCell>
                    <TableCell className="text-muted-foreground text-right text-sm">
                      {a.appliedAt}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </PreviewCard>
      </div>
    </div>
  );
}

function PreviewCard({
  title,
  href,
  children,
}: {
  title: string;
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle>{title}</CardTitle>
        <Button asChild variant="ghost" size="sm">
          <Link href={href}>
            전체보기
            <ChevronRight className="ml-1 h-4 w-4" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function EmptyRow({ children }: { children: React.ReactNode }) {
  return <div className="text-muted-foreground py-10 text-center text-sm">{children}</div>;
}
