'use client';

import { CheckCircle2, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { PhoneVerificationField } from '@/components/PhoneVerificationField';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { takeAccountLinkPrefill, type AccountLinkPrefill } from '@/lib/account-link-prefill';
import {
  addPasswordCredentialAction,
  checkLinkEmailDuplicateAction,
  getLinkTargetAction,
  type LinkTargetResult,
} from '@/lib/actions/account-link';
import { requestPhoneOtpForAccountAction } from '@/lib/actions/phone-verification';
import { EMAIL_REGEX } from '@/lib/email';

type EmailCheckStatus = 'idle' | 'checking' | 'duplicate' | 'ok';
const EMAIL_DEBOUNCE_MS = 500;

export default function LinkAccountPage() {
  const t = useTranslations();
  const router = useRouter();
  // 가입 화면에서 넘겨준 번호·이메일. URL 파라미터가 아니라 sessionStorage로
  // 오므로(개인정보를 주소창·리퍼러·로그에 남기지 않기 위해,
  // account-link-prefill.ts 참고) 서버 렌더에는 없고 하이드레이션 직후 들어온다.
  const [prefill, setPrefill] = useState<AccountLinkPrefill | null>(null);

  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  // 인증 후 조회한 대상 계정 검증 결과(+ 카카오 이메일 프리필값).
  const [target, setTarget] = useState<LinkTargetResult | null>(null);
  const [email, setEmail] = useState('');
  const [emailStatus, setEmailStatus] = useState<EmailCheckStatus>('idle');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const confirmTouched = passwordConfirm.length > 0;
  const passwordsMatch = password === passwordConfirm;

  const onVerifiedChange = (verified: boolean, phone: string) => {
    if (!verified) {
      setVerifiedPhone(null);
      setTarget(null);
      return;
    }
    setVerifiedPhone(phone);
    void getLinkTargetAction(phone).then((r) => {
      setTarget(r);
      // 입력한 이메일이 없을 때만 카카오 이메일을 기본값으로 채운다(편집 가능).
      if (r.ok && r.prefillEmail) setEmail((cur) => cur || r.prefillEmail!);
    });
  };

  // 프리필 1회 인수. 읽는 즉시 저장소에서 지워지므로 나중에 이 화면을 다시
  // 열면 빈 폼으로 시작한다.
  useEffect(() => {
    const handed = takeAccountLinkPrefill();
    if (!handed) return;
    setPrefill(handed);
    if (handed.email) setEmail((cur) => cur || handed.email);
  }, []);

  // 이메일 라이브 중복 검사(디바운스). 인증된 번호의 대상 계정 자신은 제외한다.
  useEffect(() => {
    const trimmed = email.trim();
    if (!verifiedPhone || !EMAIL_REGEX.test(trimmed)) {
      setEmailStatus('idle');
      return;
    }
    setEmailStatus('checking');
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const duplicate = await checkLinkEmailDuplicateAction(trimmed, verifiedPhone);
        if (!cancelled) setEmailStatus(duplicate ? 'duplicate' : 'ok');
      } catch {
        if (!cancelled) setEmailStatus('idle');
      }
    }, EMAIL_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [email, verifiedPhone]);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!verifiedPhone) {
      setError(t('recover.verifyFirst'));
      return;
    }
    if (emailStatus === 'duplicate') {
      setError(t('signup.emailDuplicate'));
      return;
    }
    if (password.length < 8) {
      setError(t('recover.passwordTooShort'));
      return;
    }
    if (password !== passwordConfirm) {
      setError(t('recover.passwordMismatch'));
      return;
    }
    startTransition(async () => {
      const result = await addPasswordCredentialAction({
        phone: verifiedPhone,
        email,
        password,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(t('link.success'));
      router.push('/');
      router.refresh();
    });
  };

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>{t('link.title')}</CardTitle>
          <CardDescription>{t('link.description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* key — PhoneVerificationField는 initialPhone을 초기값으로만 읽는다.
              프리필은 하이드레이션 이후에 도착하므로 한 번 remount해 반영한다
              (그 시점엔 사용자 입력이 없어 잃을 상태가 없다). */}
          <PhoneVerificationField
            key={prefill ? 'prefilled' : 'empty'}
            initialPhone={prefill?.phone ?? ''}
            requestAction={requestPhoneOtpForAccountAction}
            onVerifiedChange={onVerifiedChange}
            help={t('phone.accountModeHelp')}
          />

          {verifiedPhone && target && !target.ok && (
            <p className="text-destructive text-sm">{target.error}</p>
          )}

          {verifiedPhone && target?.ok && (
            <form onSubmit={onSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="link-email">{t('common.email')}</Label>
                {/* name/autoComplete="username" — 브라우저 저장 제안 아이디가 이
                    이메일로 잡히도록(닉네임 오입력 방지). 카카오 이메일이 기본값이나
                    사용자가 원하는 이메일로 바꿀 수 있음(제출 시 중복 검사). */}
                <Input
                  id="link-email"
                  name="username"
                  type="email"
                  autoComplete="username"
                  placeholder="example@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                {emailStatus === 'checking' && (
                  <p className="text-muted-foreground flex items-center gap-1 text-xs">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {t('signup.emailChecking')}
                  </p>
                )}
                {emailStatus === 'duplicate' && (
                  <p className="text-destructive text-sm">{t('signup.emailDuplicate')}</p>
                )}
                {emailStatus === 'ok' && (
                  <p className="text-success flex items-center gap-1 text-sm">
                    <CheckCircle2 className="h-4 w-4" />
                    {t('signup.emailAvailable')}
                  </p>
                )}
                {emailStatus !== 'duplicate' && (
                  <p className="text-muted-foreground text-xs">{t('link.emailHint')}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="link-password">{t('common.password')}</Label>
                <PasswordInput
                  id="link-password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="link-password-confirm">{t('link.passwordConfirm')}</Label>
                <PasswordInput
                  id="link-password-confirm"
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
                disabled={
                  pending ||
                  !passwordsMatch ||
                  password.length < 8 ||
                  emailStatus === 'checking' ||
                  emailStatus === 'duplicate'
                }
              >
                {pending ? '처리 중…' : t('link.submit')}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
