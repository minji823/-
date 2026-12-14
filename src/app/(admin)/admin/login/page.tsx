'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, useTransition } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { adminLoginAction } from './actions';

export default function AdminLoginPage() {
  const searchParams = useSearchParams();
  const redirect = searchParams.get('redirect') ?? '/admin/dashboard';
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>관리자 로그인</CardTitle>
          <CardDescription>운영자 계정으로 로그인하세요</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            action={(formData) => {
              setError(null);
              startTransition(async () => {
                const result = await adminLoginAction(formData);
                if (!result.ok) setError(result.error);
              });
            }}
            className="space-y-4"
          >
            <input type="hidden" name="redirect" value={redirect} />
            <div className="space-y-2">
              <Label htmlFor="email">이메일</Label>
              <Input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="admin@example.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">비밀번호</Label>
              <Input
                id="password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
              />
            </div>

            {error && <p className="text-destructive text-sm">{error}</p>}

            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? '로그인 중...' : '로그인'}
            </Button>
          </form>

          <p className="text-muted-foreground mt-6 text-center text-xs">
            관리자 계정은 내부에서 직접 발급합니다.
            <br />
            가입은 일반 사이트(Campaign Hub)를 통해 가능합니다.
          </p>
          <div className="mt-2 flex items-center justify-center">
            <Link href="/" className="text-xs underline">
              일반 페이지로
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
