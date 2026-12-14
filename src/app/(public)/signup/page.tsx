'use client';

import { CheckCircle2, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { AgreementBlock } from '@/components/AgreementBlock';
import { PhoneVerificationField } from '@/components/PhoneVerificationField';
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
import { PasswordInput } from '@/components/ui/password-input';
import { writeAccountLinkPrefill } from '@/lib/account-link-prefill';
import { EMAIL_REGEX } from '@/lib/email';

import { checkEmailDuplicateAction, signupAction } from './actions';

// 이메일 입력 → 디바운스 → 중복 검사 라이프사이클 상태.
type EmailCheckStatus = 'idle' | 'checking' | 'duplicate' | 'ok';
const EMAIL_DEBOUNCE_MS = 500;

// Field-level errors keyed by form field. Used to surface inline messages
// under the offending input instead of clearing the whole form on submit
// (which was the React 19 form-action default behavior).
type FieldErrors = Partial<Record<'name' | 'email' | 'password' | 'phone' | 'agree', string>>;

export default function SignupPage() {
  const t = useTranslations();
  const router = useRouter();
  // 이미 가입된 번호 감지 시: 카카오 전용 계정이면 통합 유도 모달을 띄운다.
  const [integratePhone, setIntegratePhone] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<FieldErrors>({});
  // 전화번호 인증 통과 여부 — 가입 버튼 활성 조건. PhoneVerificationField가
  // 통과/해제 시점에 알려줌. 전화번호 자체도 함께 받아 가입 폼 제출 시
  // form input과의 일치성을 마지막으로 한 번 더 확인.
  const [phoneVerified, setPhoneVerified] = useState(false);
  // 이메일 입력 디바운스 + 중복 검사 상태. 입력 멈춘 뒤 500ms에 검사 호출,
  // 그 사이 다시 입력하면 timer 정리 후 새로 시작.
  const [email, setEmail] = useState('');
  const [emailStatus, setEmailStatus] = useState<EmailCheckStatus>('idle');
  const emailInputRef = useRef<HTMLInputElement>(null);
  // 비밀번호 + 재입력 일치 확인.
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const passwordsMatch = password === passwordConfirm;
  const confirmTouched = passwordConfirm.length > 0;

  // 크롬/비밀번호 매니저 자동완성은 controlled input의 onChange를 항상
  // 발사하지 않는다(특히 페이지 로드 시 채워지는 경우). 그 결과 DOM 값과 React
  // state가 어긋나 중복 검사가 돌지 않은 채 제출돼버린다. 마운트 직후 한 번
  // 실제 DOM 값을 읽어 동기화하고, :-webkit-autofill 애니메이션 이벤트로
  // 로드-시점 자동완성도 잡는다.
  const syncEmailFromDom = () => {
    const domValue = emailInputRef.current?.value ?? '';
    setEmail((prev) => (prev === domValue ? prev : domValue));
  };
  useEffect(() => {
    syncEmailFromDom();
  }, []);

  useEffect(() => {
    const trimmed = email.trim();
    if (!EMAIL_REGEX.test(trimmed)) {
      setEmailStatus('idle');
      return;
    }
    setEmailStatus('checking');
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const duplicate = await checkEmailDuplicateAction(trimmed);
        if (cancelled) return;
        setEmailStatus(duplicate ? 'duplicate' : 'ok');
      } catch {
        if (!cancelled) setEmailStatus('idle');
      }
    }, EMAIL_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [email]);

  // 가입 폼은 인플루언서 단일 타입으로 한정 (입점사 기능 활성화 전까지).
  // 역할 선택 UI는 가리고 서버 액션도 'influencer'로 고정.

  if (pendingEmail) {
    return (
      <div className="container mx-auto max-w-md px-4 py-16">
        <Card>
          <CardHeader>
            <CardTitle>{t('signup.checkEmailTitle')}</CardTitle>
            <CardDescription>
              {t.rich('signup.checkEmailDescription', {
                email: pendingEmail,
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </CardDescription>
          </CardHeader>
          <CardContent className="text-muted-foreground space-y-3 text-sm">
            <p>{t('signup.checkEmailSpam')}</p>
            <p>
              {t.rich('signup.signupOtherAccount', {
                action: (chunks) => (
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => {
                      setPendingEmail(null);
                      setErrors({});
                    }}
                  >
                    {chunks}
                  </button>
                ),
              })}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    // Block React 19's default form-action reset so the user's other field
    // values survive a validation failure.
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setErrors({});

    if (password !== passwordConfirm) {
      setErrors({ password: t('signup.errorPasswordMismatch') });
      return;
    }

    startTransition(async () => {
      const result = await signupAction(formData);
      if (!result.ok) {
        const fieldErrors: FieldErrors = result.errors ?? {};
        const general = result.error;
        if (general) {
          toast.error(general);
        }
        if (Object.keys(fieldErrors).length === 0 && general) {
          // No specific field — surface as a generic email error since most
          // backend rejections are duplicate-email.
          fieldErrors.email = general;
        }
        setErrors(fieldErrors);
        return;
      }
      if (result.needsEmailConfirmation) {
        setPendingEmail(result.email);
      }
      // else: server action redirected to / already
    });
  };

  // 제출 가능 조건: 휴대폰 인증 + 이메일 형식 유효 + 중복검사가 진행 중도
  // 중복도 아닐 것. 'checking' 동안 막아야 자동완성 직후 디바운스가 끝나기 전에
  // 제출돼 검사를 건너뛰는 버그를 차단한다. 네트워크 실패로 'idle'이 된
  // 경우는 서버 액션이 최종 중복 검사를 하므로 허용한다.
  const emailFormatValid = EMAIL_REGEX.test(email.trim());
  const canSubmit =
    !pending &&
    phoneVerified &&
    emailFormatValid &&
    emailStatus !== 'checking' &&
    emailStatus !== 'duplicate' &&
    password.length >= 8 &&
    passwordsMatch;

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card>
        <CardHeader>
          <CardTitle>{t('common.signup')}</CardTitle>
          <CardDescription>{t('signup.startDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* The demo sends no verification codes, so the form below cannot be
              completed — point visitors at the demo accounts instead. */}
          <div className="bg-muted rounded-md px-3 py-3 text-sm">
            <p className="font-medium">데모 사이트에서는 회원가입이 되지 않습니다.</p>
            <p className="text-muted-foreground mt-1">
              가입에 필요한 휴대폰 인증번호를 보내지 않습니다.{' '}
              <Link href="/login" className="text-primary hover:underline">
                데모 계정으로 로그인
              </Link>
              해서 둘러보세요.
            </p>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            {/* role은 인플루언서 고정 — UI 숨김 + hidden input으로 서버 전송 */}
            <input type="hidden" name="role" value="influencer" />

            <div className="space-y-2">
              <Label htmlFor="name">{t('signup.name')}</Label>
              <Input id="name" name="name" required placeholder={t('signup.namePlaceholder')} />
              {errors.name && <p className="text-destructive text-sm">{errors.name}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="email">{t('common.email')}</Label>
              <Input
                ref={emailInputRef}
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="example@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                // :-webkit-autofill 애니메이션(globals 스타일) → 자동완성 값 동기화.
                onAnimationStart={(e) => {
                  if (e.animationName === 'onAutoFillStart') syncEmailFromDom();
                }}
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
              {emailStatus === 'ok' && !errors.email && (
                <p className="text-success flex items-center gap-1 text-sm">
                  <CheckCircle2 className="h-4 w-4" />
                  {t('signup.emailAvailable')}
                </p>
              )}
              {/* 디바운스 결과보다 server-side errors.email이 우선 (예: 가입 직후 race) */}
              {errors.email && emailStatus !== 'duplicate' && (
                <p className="text-destructive text-sm">{errors.email}</p>
              )}
            </div>

            <PhoneVerificationField
              errorMessage={errors.phone}
              onVerifiedChange={(verified) => setPhoneVerified(verified)}
              onPhoneInUse={(kind, phone) => {
                if (kind === 'integratable') {
                  setIntegratePhone(phone);
                } else {
                  setErrors((prev) => ({ ...prev, phone: t('signup.phoneRegistered') }));
                }
              }}
            />

            <div className="space-y-2">
              <Label htmlFor="password">{t('common.password')}</Label>
              <PasswordInput
                id="password"
                name="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder={t('signup.passwordPlaceholder')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {errors.password && <p className="text-destructive text-sm">{errors.password}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="passwordConfirm">{t('signup.passwordConfirm')}</Label>
              <PasswordInput
                id="passwordConfirm"
                required
                autoComplete="new-password"
                placeholder={t('signup.passwordConfirmPlaceholder')}
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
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

            <AgreementBlock errorMessage={errors.agree} />

            <Button type="submit" className="w-full" disabled={!canSubmit}>
              {pending
                ? t('signup.submitting')
                : !phoneVerified
                  ? t('signup.phoneVerifyNote')
                  : emailStatus === 'duplicate'
                    ? t('signup.emailDuplicateCta')
                    : !emailFormatValid
                      ? t('signup.enterEmailCta')
                      : emailStatus === 'checking'
                        ? t('signup.emailCheckingCta')
                        : t('signup.submitCta')}
            </Button>
          </form>

          <p className="text-muted-foreground text-center text-sm">
            {t('signup.alreadyHaveAccount')}{' '}
            <Link href="/login" className="text-primary hover:underline">
              {t('common.login')}
            </Link>
          </p>
        </CardContent>
      </Card>

      {/* 카카오 전용 계정의 번호로 가입 시도 시 통합 유도 모달. */}
      <Dialog open={integratePhone !== null} onOpenChange={(o) => !o && setIntegratePhone(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('signup.integrateTitle')}</DialogTitle>
            <DialogDescription>{t('signup.integrateBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setIntegratePhone(null)}>
              {t('signup.integrateCancel')}
            </Button>
            <Button
              type="button"
              onClick={() => {
                // 번호·이메일은 URL이 아니라 sessionStorage로 넘긴다 — 주소창·
                // 히스토리·리퍼러·프록시 로그에 개인정보를 남기지 않기 위해서다
                // (account-link-prefill.ts 참고).
                writeAccountLinkPrefill({ phone: integratePhone ?? '', email: email.trim() });
                router.push('/link-account');
              }}
            >
              {t('signup.integrateConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
