'use client';

import { AlertCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { MannerTemperature } from '@/components/MannerTemperature';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatKoreanMobile } from '@/lib/phone';
import type { AdminMemberRow, MemberStatus } from '@/lib/queries/admin';

type StatusFilter = 'all' | MemberStatus;

const STATUS_LABEL: Record<StatusFilter, string> = {
  all: '전체',
  active: '활성',
  withdrawn: '탈퇴',
};

function StatusBadge({ status }: { status: MemberStatus }) {
  return status === 'active' ? (
    <Badge className="bg-success">활성</Badge>
  ) : (
    <Badge variant="secondary">탈퇴</Badge>
  );
}

export function AdminMembersView({ members }: { members: AdminMemberRow[] }) {
  const router = useRouter();
  // 계정 상태(활성/탈퇴)와 블랙리스트는 별개 차원 — 각각 독립 필터.
  const [status, setStatus] = useState<StatusFilter>('all');
  const [blacklistOnly, setBlacklistOnly] = useState(false);

  const statusCounts: Record<StatusFilter, number> = {
    all: members.length,
    active: members.filter((m) => m.status === 'active').length,
    withdrawn: members.filter((m) => m.status === 'withdrawn').length,
  };
  const blacklistCount = members.filter((m) => m.blacklisted).length;

  const rows = members.filter(
    (m) => (status === 'all' || m.status === status) && (!blacklistOnly || m.blacklisted),
  );

  return (
    <div className="container mx-auto space-y-8 px-4 py-8">
      <div>
        <h2 className="mb-2">회원 관리</h2>
        <p className="text-muted-foreground text-sm">
          일반 회원(인플루언서)의 개인정보·신청내역을 확인하고, 관리자 메모·블랙리스트·매너 온도를
          관리합니다. 탈퇴 회원의 개인정보도 계속 열람할 수 있습니다.
        </p>
      </div>

      <Card>
        <CardHeader className="gap-4">
          <CardTitle>회원 목록 ({rows.length})</CardTitle>
          <div className="flex flex-wrap items-center gap-4">
            <Tabs value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
              <TabsList>
                {(['all', 'active', 'withdrawn'] as const).map((f) => (
                  <TabsTrigger key={f} value={f}>
                    {STATUS_LABEL[f]} ({statusCounts[f]})
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox
                checked={blacklistOnly}
                onCheckedChange={(c) => setBlacklistOnly(c === true)}
              />
              <Label className="cursor-pointer text-sm font-normal">
                블랙리스트만 ({blacklistCount})
              </Label>
            </label>
          </div>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <div className="text-muted-foreground py-12 text-center">해당하는 회원이 없습니다.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>이름</TableHead>
                  <TableHead>이메일</TableHead>
                  <TableHead>연락처</TableHead>
                  <TableHead>매너 온도</TableHead>
                  <TableHead>신청</TableHead>
                  <TableHead>가입일</TableHead>
                  <TableHead>상태</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow
                    key={m.id}
                    className="hover:bg-muted/50 cursor-pointer"
                    // 행 전체를 링크처럼 — 상세로 이동.
                    onClick={() => router.push(`/admin/members/${m.id}`)}
                  >
                    <TableCell className="flex items-center gap-1 font-medium">
                      <Link
                        href={`/admin/members/${m.id}`}
                        className="hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {m.name}
                      </Link>
                      {m.blacklisted && <AlertCircle className="size-4 stroke-3 text-red-500" />}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">{m.email}</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {m.phone ? formatKoreanMobile(m.phone) : '—'}
                    </TableCell>
                    <TableCell>
                      {m.mannerScore !== null ? (
                        <MannerTemperature score={m.mannerScore} compact />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell>{m.applicationCount}건</TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {m.registeredAt}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusBadge status={m.status} />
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
