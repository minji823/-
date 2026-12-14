'use client';

import { CheckCircle2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { PhoneVerificationField } from '@/components/PhoneVerificationField';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { findEmailByPhoneAction, type FindIdResult } from '@/lib/actions/account-recovery';
import { requestPhoneOtpForAccountAction } from '@/lib/actions/phone-verification';

export default function FindIdPage() {
  const t = useTranslations();
  const [result, setResult] = useState<FindIdResult | null>(null);

  const onVerifiedChange = (verified: boolean, phone: string) => {
    if (!verified) {
      setResult(null);
      return;
    }
    void findEmailByPhoneAction(phone).then(setResult);
  };

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>{t('recover.findIdTitle')}</CardTitle>
          <CardDescription>{t('recover.findIdDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <PhoneVerificationField
            requestAction={requestPhoneOtpForAccountAction}
            onVerifiedChange={onVerifiedChange}
            help={t('phone.accountModeHelp')}
          />

          {result?.ok && (
            <div className="bg-muted space-y-3 rounded-md p-4">
              <p className="text-muted-foreground text-xs">{t('recover.loginMethodsTitle')}</p>
              {result.hasEmail && result.maskedEmail && (
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="text-success h-4 w-4 shrink-0" />
                  <span className="text-sm">
                    <span className="text-muted-foreground">{t('recover.methodEmail')}</span>{' '}
                    <span className="font-mono font-medium">{result.maskedEmail}</span>
                  </span>
                </div>
              )}
              {result.hasKakao && (
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="text-success h-4 w-4 shrink-0" />
                  <span className="text-sm">{t('recover.methodKakaoInUse')}</span>
                </div>
              )}
              {/* 카카오 전용 계정 — 이메일 로그인은 계정 통합으로만 추가한다. */}
              {result.hasKakao && !result.hasEmail && (
                <p className="text-muted-foreground text-xs">
                  {t('recover.linkAccountHint')}{' '}
                  <Link href="/link-account" className="underline">
                    {t('recover.linkAccountCta')}
                  </Link>
                </p>
              )}
            </div>
          )}

          {result && !result.ok && <p className="text-destructive text-sm">{result.error}</p>}

          <div className="grid grid-cols-2 gap-2">
            <Button asChild variant="outline">
              <Link href="/login">{t('recover.loginCta')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/reset-password">{t('recover.resetPasswordCta')}</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
