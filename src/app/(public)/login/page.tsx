'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { DemoLoginPanel } from '@/components/DemoLoginPanel';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';

import { loginAction } from './actions';

export default function LoginPage() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const redirect = searchParams.get('redirect') ?? '/';
  const callbackError = searchParams.get('error');
  const [error, setError] = useState<string | null>(
    callbackError === 'auth_callback' || callbackError === 'missing_code'
      ? t('login.errorAuthCallback')
      : callbackError === 'phone_in_use'
        ? t('login.errorPhoneInUse')
        : callbackError === 'rejoin_blocked'
          ? t('login.errorRejoinBlocked')
          : null,
  );
  const [pending, startTransition] = useTransition();
  // 계정 통합 완료 후 재로그인 안내(에러 아님).
  const merged = searchParams.get('merged') === '1';
  // 통합 화면에서 "취소하고 로그아웃"을 누른 경우 — 임시 카카오 계정은 삭제됐다.
  const mergeCanceled = searchParams.get('merge_canceled') === '1';

  // Supabase 암묵적(implicit) 플로우 에러는 URL 해시(#error=...)로 오는데 서버
  // 콜백엔 전달되지 않는다(해시는 서버로 안 감). 마운트 시 해시를 읽어 안내를
  // 띄우고 해시를 정리한다. 예: 카카오 재로그인 시 트리거 실패로 오던
  // "Database error saving new user"가 조용히 삼켜지던 문제 방어.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (hash && hash.includes('error')) {
      const params = new URLSearchParams(hash.replace(/^#/, ''));
      if (params.get('error') || params.get('error_description')) {
        setError(t('login.errorAuthCallback'));
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, [t]);

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>{t('common.login')}</CardTitle>
          <CardDescription>{t('login.description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {merged && (
            <p className="border-success/40 bg-success/5 text-success rounded-md border px-3 py-2 text-sm">
              {t('login.merged')}
            </p>
          )}

          {mergeCanceled && (
            <p className="text-muted-foreground bg-muted rounded-md px-3 py-2 text-sm">
              {t('login.mergeCanceled')}
            </p>
          )}

          <DemoLoginPanel />

          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-card text-muted-foreground px-2">{t('common.or')}</span>
            </div>
          </div>

          <form
            action={(formData) => {
              setError(null);
              startTransition(async () => {
                const result = await loginAction(formData);
                if (!result.ok) setError(result.error);
              });
            }}
            className="space-y-4"
          >
            <input type="hidden" name="redirect" value={redirect} />
            <div className="space-y-2">
              <Label htmlFor="email">{t('common.email')}</Label>
              <Input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="example@email.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">{t('common.password')}</Label>
              <PasswordInput
                id="password"
                name="password"
                required
                autoComplete="current-password"
              />
            </div>

            {error && <p className="text-destructive text-sm">{error}</p>}

            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? t('login.loggingIn') : t('login.loginWithEmail')}
            </Button>
          </form>

          {/* Signup, account lookup and password reset all need a verification
              code by phone, which the demo does not send — so they are not
              offered here. */}
        </CardContent>
      </Card>
    </div>
  );
}
