'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { changePasswordAction } from '@/lib/actions/password';

export function ChangePasswordView({
  hasPassword,
  forced,
}: {
  // 비밀번호 로그인 수단이 있는 계정인지(이메일 가입 또는 계정 통합 완료). 카카오 전용
  // 계정은 폼 대신 계정 통합 안내를 본다 — 서버(changePasswordAction)도 같은 기준으로 막는다.
  hasPassword: boolean;
  // 관리자가 만든 입점사 계정의 임시 비밀번호 강제 변경 중인지. 안내 문구만 달라진다.
  forced: boolean;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!hasPassword) {
    return (
      <div className="container mx-auto max-w-md px-4 py-12">
        <Card>
          <CardHeader>
            <CardTitle>비밀번호 변경</CardTitle>
            <CardDescription>
              카카오 로그인으로 가입한 계정이라 비밀번호가 없습니다. 이메일 로그인을 추가하려면 계정
              통합을 이용해주세요.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-2">
            <Button asChild variant="outline">
              <Link href="/me/profile">내 정보로</Link>
            </Button>
            <Button asChild>
              <Link href="/link-account">계정 통합</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (!current) {
      setError('현재 비밀번호를 입력해주세요.');
      return;
    }
    if (password.length < 8) {
      setError('비밀번호는 8자 이상이어야 합니다.');
      return;
    }
    if (password !== confirm) {
      setError('비밀번호가 일치하지 않습니다.');
      return;
    }
    startTransition(async () => {
      const result = await changePasswordAction({
        currentPassword: current,
        newPassword: password,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('비밀번호가 변경되었습니다.');
      router.push('/');
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto max-w-md px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle>비밀번호 변경</CardTitle>
          <CardDescription>
            {forced
              ? '계속하려면 새 비밀번호를 설정해주세요. 현재 비밀번호에는 안내받은 임시 비밀번호를 입력합니다.'
              : '본인 확인을 위해 현재 비밀번호를 입력한 뒤 새 비밀번호를 설정해주세요.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="current-password">현재 비밀번호</Label>
              <PasswordInput
                id="current-password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">새 비밀번호</Label>
              <PasswordInput
                id="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <p className="text-muted-foreground text-xs">8자 이상으로 입력해주세요.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm">새 비밀번호 확인</Label>
              <PasswordInput
                id="confirm"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>
            {error && <p className="text-destructive text-sm">{error}</p>}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? '변경 중…' : '비밀번호 변경'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
