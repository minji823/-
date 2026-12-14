'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { ApplicationStatusBadge } from '@/components/ApplicationStatusBadge';
import { MannerScoreAdjustForm } from '@/components/MannerScoreAdjustForm';
import { MannerTemperature } from '@/components/MannerTemperature';
import { VerifiedSocialRow } from '@/components/SocialVerifiedInfo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { setMemberBlacklistAction, updateMemberAdminMemoAction } from '@/lib/actions/admin-member';
import { SOCIAL_PLATFORMS } from '@/lib/domain/social';
import type { VerifiedSocialMap } from '@/lib/domain/verified-social';
import { formatKoreanMobile } from '@/lib/phone';
import type { AdminMemberAuditEntry, AdminMemberDetail } from '@/lib/queries/admin';

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-2 py-2">
      <span className="text-muted-foreground text-sm">{label}</span>
      <span className="text-sm">{value}</span>
    </div>
  );
}

export function AdminMemberDetailView({ member }: { member: AdminMemberDetail }) {
  return (
    <div className="container mx-auto max-w-4xl space-y-6 px-4 py-8">
      <div>
        <Button variant="ghost" size="sm" asChild className="mb-2 -ml-2">
          <Link href="/admin/members">
            <ArrowLeft className="mr-1 h-4 w-4" />
            회원 목록으로
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <h2>{member.name}</h2>
          {member.withdrawn && <Badge variant="secondary">탈퇴</Badge>}
          {member.blacklisted && <Badge variant="destructive">블랙리스트</Badge>}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>개인정보</CardTitle>
          {member.withdrawn && (
            <CardDescription>
              탈퇴한 회원입니다 ({member.withdrawnAt}). 아래는 탈퇴 시점에 보관된 개인정보입니다.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="divide-y">
          <InfoRow label="이름" value={member.name} />
          <InfoRow label="아이디(이메일)" value={member.email} />
          <InfoRow label="연락 이메일" value={member.contactEmail ?? '—'} />
          <InfoRow label="연락처" value={member.phone ? formatKoreanMobile(member.phone) : '—'} />
          <InfoRow label="가입일" value={member.registeredAt} />
          {member.withdrawn && member.withdrawnAt && (
            <InfoRow label="탈퇴일" value={member.withdrawnAt} />
          )}
        </CardContent>
      </Card>

      {member.role === 'influencer' && <SocialsCard socials={member.socials} />}

      <Card>
        <CardHeader>
          <CardTitle>캠페인 신청내역 ({member.applications.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {member.applications.length === 0 ? (
            <div className="text-muted-foreground py-8 text-center">신청 내역이 없습니다.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>캠페인</TableHead>
                  <TableHead>방문일</TableHead>
                  <TableHead>신청일</TableHead>
                  <TableHead>상태</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {member.applications.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">
                      <Link href={`/admin/applicants/${a.campaignId}`} className="hover:underline">
                        {a.campaignTitle}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">
                      {a.visitDate ?? '—'}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-sm">{a.appliedAt}</TableCell>
                    <TableCell>
                      <ApplicationStatusBadge status={a.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {member.mannerScore !== null && member.influencerId && (
        <Card>
          <CardHeader>
            <CardTitle>매너 온도</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <MannerTemperature score={member.mannerScore} />
            <MannerScoreAdjustForm
              influencerId={member.influencerId}
              currentScore={member.mannerScore}
            />
          </CardContent>
        </Card>
      )}

      <AdminMemoCard profileId={member.id} initialMemo={member.adminMemo} />

      <BlacklistCard
        profileId={member.id}
        blacklisted={member.blacklisted}
        reason={member.blacklistReason}
      />

      <AuditHistoryCard logs={member.auditLogs} />
    </div>
  );
}

// 「내 정보」에 등록된 현재 채널 — 지원자 화면과 같은 값이다. 지표는 마지막 저장·
// 새로고침·자동 갱신(크론) 시점 값이다.
function SocialsCard({ socials }: { socials: VerifiedSocialMap }) {
  const rows = SOCIAL_PLATFORMS.flatMap((p) => {
    const social = socials[p];
    return social ? [social] : [];
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>소셜미디어</CardTitle>
        <CardDescription>
          회원이 내 정보에 등록한 채널입니다. 지원자 화면도 같은 값을 보여줍니다.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <div className="text-muted-foreground py-4 text-center text-sm">
            등록된 소셜미디어가 없습니다.
          </div>
        ) : (
          <div className="space-y-3">
            {rows.map((social) => (
              <VerifiedSocialRow
                key={social.platform}
                social={social}
                showVerified={false}
                showEmptyNote
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AdminMemoCard({
  profileId,
  initialMemo,
}: {
  profileId: string;
  initialMemo: string | null;
}) {
  const router = useRouter();
  const [memo, setMemo] = useState(initialMemo ?? '');
  const [pending, startTransition] = useTransition();

  const save = () => {
    startTransition(async () => {
      const result = await updateMemberAdminMemoAction({ profileId, memo });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('메모를 저장했습니다.');
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>관리자 메모</CardTitle>
        <CardDescription>관리자 전용 메모입니다. 회원에게는 노출되지 않습니다.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          placeholder="예) 연락 잘 되는 회원. 재방문 의사 있음."
          rows={4}
        />
        <div className="flex justify-end">
          <Button size="sm" disabled={pending} onClick={save}>
            {pending ? '저장 중…' : '메모 저장'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function BlacklistCard({
  profileId,
  blacklisted,
  reason,
}: {
  profileId: string;
  blacklisted: boolean;
  reason: string | null;
}) {
  const router = useRouter();
  const [reasonInput, setReasonInput] = useState(reason ?? '');
  const [pending, startTransition] = useTransition();

  const dispatch = (next: boolean) => {
    startTransition(async () => {
      const result = await setMemberBlacklistAction({
        profileId,
        blacklisted: next,
        reason: next ? reasonInput : undefined,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(next ? '블랙리스트에 등록했습니다.' : '블랙리스트에서 해제했습니다.');
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>블랙리스트</CardTitle>
        <CardDescription>
          표시용 플래그입니다. 로그인·신청을 자동으로 막지 않으니 운영자가 참고해 판단하세요.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {blacklisted ? (
          <>
            <div className="border-destructive/40 bg-destructive/5 rounded-md border p-3">
              <Label className="text-muted-foreground text-xs">등록 사유</Label>
              <p className="mt-1 text-sm">{reason ?? '—'}</p>
            </div>
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => dispatch(false)}
              >
                {pending ? '처리 중…' : '블랙리스트 해제'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1">
              <Label htmlFor="blacklist-reason">등록 사유</Label>
              <Textarea
                id="blacklist-reason"
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                placeholder="예) 반복 노쇼, 후기 미제출"
                rows={2}
              />
            </div>
            <div className="flex justify-end">
              <Button
                variant="destructive"
                size="sm"
                disabled={pending || !reasonInput.trim()}
                onClick={() => dispatch(true)}
              >
                {pending ? '처리 중…' : '블랙리스트 등록'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

const AUDIT_ACTION_LABEL: Record<AdminMemberAuditEntry['action'], string> = {
  manner_score_adjust: '매너 온도 조정',
  memo_update: '메모 변경',
  blacklist_add: '블랙리스트 등록',
  blacklist_remove: '블랙리스트 해제',
  phone_change: '전화번호 변경',
  contact_email_change: '연락 이메일 변경',
};

function auditDetailText(entry: AdminMemberAuditEntry): string | null {
  const d = entry.detail;
  if (!d) return null;
  switch (entry.action) {
    case 'manner_score_adjust':
      return `${String(d.from ?? '?')}°C → ${String(d.to ?? '?')}°C · ${String(d.reason ?? '')}`;
    case 'memo_update': {
      const after = typeof d.after === 'string' && d.after.length > 0 ? d.after : '(비움)';
      return after;
    }
    case 'blacklist_add':
      return typeof d.reason === 'string' ? d.reason : null;
    case 'blacklist_remove':
      return null;
    // 연락처 변경은 회원 본인이 한 것이다(actorName = 본인 이름). 알림톡이
    // 어느 번호로 나가고 있었는지를 되짚을 유일한 기록이라 값을 그대로 적는다.
    case 'phone_change': {
      const from = typeof d.from === 'string' ? formatKoreanMobile(d.from) : '미등록';
      const to = typeof d.to === 'string' ? formatKoreanMobile(d.to) : '?';
      return `${from} → ${to}`;
    }
    case 'contact_email_change': {
      const from = typeof d.from === 'string' ? d.from : '미등록';
      const to = typeof d.to === 'string' ? d.to : '미등록';
      return `${from} → ${to}`;
    }
  }
}

function AuditHistoryCard({ logs }: { logs: AdminMemberAuditEntry[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>회원 변경 이력 ({logs.length})</CardTitle>
        <CardDescription>
          매너 온도 조정·메모 변경·블랙리스트 등록/해제와 회원 본인의 연락처 변경 기록입니다.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {logs.length === 0 ? (
          <div className="text-muted-foreground py-8 text-center">변경 이력이 없습니다.</div>
        ) : (
          <ul className="space-y-3">
            {logs.map((log) => {
              const detail = auditDetailText(log);
              return (
                <li key={log.id} className="border-muted border-l-2 pl-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{AUDIT_ACTION_LABEL[log.action]}</span>
                    <span className="text-muted-foreground text-xs">{log.at}</span>
                    <span className="text-muted-foreground text-xs">· {log.actorName}</span>
                  </div>
                  {detail && (
                    <p className="text-muted-foreground mt-0.5 text-sm break-words">{detail}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
