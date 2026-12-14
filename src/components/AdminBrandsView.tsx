'use client';

import { Copy } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { createBrandAccountAction } from '@/lib/actions/brand';
import type { AdminBrandRow } from '@/lib/queries/admin';

const BRAND_EMAIL_DOMAIN = 'brand.example.com';

export function AdminBrandsView({ brands }: { brands: AdminBrandRow[] }) {
  const [createdCreds, setCreatedCreds] = useState<{
    email: string;
    password: string;
  } | null>(null);

  return (
    <div className="container mx-auto space-y-8 px-4 py-8">
      <div>
        <h2 className="mb-2">입점사 관리</h2>
        <p className="text-muted-foreground text-sm">
          관리자가 직접 계정을 생성합니다. 입점사 셀프 가입은 운영하지 않아요. 생성된 계정은 최초
          로그인 시 비밀번호를 재설정합니다.
        </p>
      </div>

      <CreateBrandCard onCreated={setCreatedCreds} />

      <BrandsListCard brands={brands} />

      <CredentialsDialog creds={createdCreds} onClose={() => setCreatedCreds(null)} />
    </div>
  );
}

function CreateBrandCard({
  onCreated,
}: {
  onCreated: (creds: { email: string; password: string }) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [emailMode, setEmailMode] = useState<'real' | 'synthetic'>('real');

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const payload = {
      emailMode,
      email: emailMode === 'real' ? String(fd.get('email') ?? '') : undefined,
      slug: emailMode === 'synthetic' ? String(fd.get('slug') ?? '') : undefined,
      contactName: String(fd.get('contactName') ?? ''),
      businessName: String(fd.get('businessName') ?? ''),
      businessRegistrationNo: String(fd.get('businessRegistrationNo') ?? ''),
      phone: String(fd.get('phone') ?? ''),
    };
    startTransition(async () => {
      const result = await createBrandAccountAction(payload);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      onCreated({ email: result.email, password: result.password });
      formRef.current?.reset();
      setEmailMode('real');
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>새 입점사 등록</CardTitle>
        <CardDescription>
          입점사 이메일이 있으면 그대로, 없으면 직접 입력 (example@{BRAND_EMAIL_DOMAIN})을
          사용하세요.
          <br />
          임시 비밀번호는 자동 생성되며 등록 후 한 번만 표시됩니다.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} onSubmit={onSubmit} className="space-y-4">
          <Tabs value={emailMode} onValueChange={(v) => setEmailMode(v as 'real' | 'synthetic')}>
            <TabsList>
              <TabsTrigger value="real">입점사 메일</TabsTrigger>
              <TabsTrigger value="synthetic">직접입력</TabsTrigger>
            </TabsList>
            <TabsContent value="real" className="mt-4 space-y-2">
              <Label htmlFor="email">이메일 *</Label>
              <Input
                id="email"
                name="email"
                type="email"
                placeholder="kim@example.com"
                required={emailMode === 'real'}
              />
            </TabsContent>
            <TabsContent value="synthetic" className="mt-4 space-y-2">
              <Label htmlFor="slug">슬러그 *</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="slug"
                  name="slug"
                  placeholder="vinatours-vn"
                  pattern="[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?"
                  title="영문 소문자·숫자·하이픈, 2-30자"
                  required={emailMode === 'synthetic'}
                  className="font-mono"
                />
                <span className="text-muted-foreground text-sm whitespace-nowrap">
                  @{BRAND_EMAIL_DOMAIN}
                </span>
              </div>
              <p className="text-muted-foreground text-xs">
                영문 소문자·숫자·하이픈 2–30자. 회사명·국가 코드 등을 조합해 식별 가능한 값으로.
              </p>
            </TabsContent>
          </Tabs>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="contactName">담당자 이름 *</Label>
              <Input id="contactName" name="contactName" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">연락처 (선택)</Label>
              <Input id="phone" name="phone" placeholder="010-1234-5678" />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="businessName">사업자명 *</Label>
              <Input id="businessName" name="businessName" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="businessRegistrationNo">사업자등록번호 (선택)</Label>
              <Input id="businessRegistrationNo" name="businessRegistrationNo" />
            </div>
          </div>

          <Button type="submit" disabled={pending}>
            {pending ? '생성 중…' : '계정 생성'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function BrandsListCard({ brands }: { brands: AdminBrandRow[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>입점사 목록 ({brands.length})</CardTitle>
      </CardHeader>
      <CardContent>
        {brands.length === 0 ? (
          <div className="text-muted-foreground py-12 text-center">등록된 입점사가 없습니다.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>사업자명</TableHead>
                <TableHead>담당자</TableHead>
                <TableHead>이메일</TableHead>
                <TableHead>사업자등록번호</TableHead>
                <TableHead>캠페인</TableHead>
                <TableHead>등록일</TableHead>
                <TableHead>상태</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {brands.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-medium">{b.businessName}</TableCell>
                  <TableCell>{b.contactName}</TableCell>
                  <TableCell className="text-muted-foreground text-sm">{b.contactEmail}</TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {b.businessRegistrationNo ?? '—'}
                  </TableCell>
                  <TableCell>{b.campaignCount}건</TableCell>
                  <TableCell className="text-muted-foreground text-sm">{b.registeredAt}</TableCell>
                  <TableCell>
                    {b.verified ? (
                      <Badge className="bg-success">활성</Badge>
                    ) : (
                      <Badge variant="outline">정지</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function CredentialsDialog({
  creds,
  onClose,
}: {
  creds: { email: string; password: string } | null;
  onClose: () => void;
}) {
  const open = creds !== null;

  const copyAll = () => {
    if (!creds) return;
    const text = `이메일: ${creds.email}\n비밀번호: ${creds.password}`;
    navigator.clipboard.writeText(text).then(
      () => toast.success('계정 정보가 클립보드에 복사되었습니다.'),
      () => toast.error('복사에 실패했습니다.'),
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>입점사 계정 생성 완료</DialogTitle>
          <DialogDescription>
            이 비밀번호는 이 창을 닫으면 다시 볼 수 없어요. 입점사에 안전한 채널로 전달하세요.
            입점사는 최초 로그인 시 비밀번호를 변경하게 됩니다.
          </DialogDescription>
        </DialogHeader>
        {creds && (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-muted-foreground text-xs">이메일</Label>
              <div className="bg-muted rounded px-3 py-2 font-mono text-sm">{creds.email}</div>
            </div>
            <div className="space-y-1">
              <Label className="text-muted-foreground text-xs">임시 비밀번호</Label>
              <div className="bg-muted rounded px-3 py-2 font-mono text-sm">{creds.password}</div>
            </div>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={copyAll}>
            <Copy className="mr-2 h-4 w-4" />
            전체 복사
          </Button>
          <Button type="button" onClick={onClose}>
            확인
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
