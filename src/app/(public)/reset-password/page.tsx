'use client';

import { CheckCircle2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { PhoneVerificationField } from '@/components/PhoneVerificationField';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { resetPasswordByPhoneAction } from '@/lib/actions/account-recovery';
import { requestPhoneOtpForResetAction } from '@/lib/actions/phone-verification';

export default function ResetPasswordPage() {
  const t = useTranslations();
  const router = useRouter();
  // 이메일은 인증(OTP 발송) 단계에서 입력 — 이메일+전화번호가 회원정보와
  // 일치할 때만 인증번호가 발송된다.
  const [email, setEmail] = useState('');
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const confirmTouched = passwordConfirm.length > 0;
  const passwordsMatch = password === passwordConfirm;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!verifiedPhone) {
      setError(t('recover.verifyFirst'));
      return;
    }
    if (password.length < 8) {
      setError(t('recover.passwordTooShort'));
      return;
    }
    if (!passwordsMatch) {
      setError(t('recover.passwordMismatch'));
      return;
    }
    startTransition(async () => {
      const result = await resetPasswordByPhoneAction({
        phone: verifiedPhone,
        email,
        newPassword: password,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(t('recover.resetSuccess'));
      router.push('/login');
    });
  };

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>{t('recover.resetTitle')}</CardTitle>
          <CardDescription>{t('recover.resetDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* 아이디(이메일) — 인증번호 발송 전에 입력. autoComplete="username"으로
              비밀번호 저장 시 올바른 아이디에 매핑되도록 한다. */}
          <div className="space-y-2">
            <Label htmlFor="reset-email">{t('recover.resetEmailLabel')}</Label>
            <Input
              id="reset-email"
              type="email"
              autoComplete="username"
              placeholder="example@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={verifiedPhone !== null}
              required
            />
            <p className="text-muted-foreground text-xs">{t('recover.resetVerifyHint')}</p>
          </div>

          <PhoneVerificationField
            requestAction={(phone) => requestPhoneOtpForResetAction(phone, email)}
            onVerifiedChange={(verified, phone) => setVerifiedPhone(verified ? phone : null)}
          />

          {verifiedPhone && (
            <form onSubmit={onSubmit} className="space-y-4">
              {/* 저장된 로그인 정보 매핑을 위해 username(email)을 숨김으로 함께 제출. */}
              <input type="hidden" name="username" autoComplete="username" value={email} readOnly />
              <div className="space-y-2">
                <Label htmlFor="new-password">{t('recover.newPassword')}</Label>
                <PasswordInput
                  id="new-password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-password-confirm">{t('recover.newPasswordConfirm')}</Label>
                <PasswordInput
                  id="new-password-confirm"
                  autoComplete="new-password"
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  required
                />
                {confirmTouched &&
                  (passwordsMatch ? (
                    <p className="text-success flex items-center gap-1 text-sm">
                      <CheckCircle2 className="h-4 w-4" />
                      {t('recover.passwordMatch')}
                    </p>
                  ) : (
                    <p className="text-destructive text-sm">{t('recover.passwordMismatch')}</p>
                  ))}
              </div>
              {error && <p className="text-destructive text-sm">{error}</p>}
              <Button
                type="submit"
                className="w-full"
                disabled={pending || !passwordsMatch || password.length < 8}
              >
                {pending ? '처리 중…' : t('recover.resetSubmit')}
              </Button>
            </form>
          )}

          {/* 카카오 전용 계정은 재설정할 비밀번호가 없다 — 인증번호 요청에서 막히기 전에
              갈 곳을 보여 준다(서버 거절 문구도 같은 안내다). */}
          <p className="text-muted-foreground text-xs">
            {t('recover.linkAccountHint')}{' '}
            <Link href="/link-account" className="underline">
              {t('recover.linkAccountCta')}
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
