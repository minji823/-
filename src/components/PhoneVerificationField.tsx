'use client';

import { CheckCircle2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  requestPhoneVerificationAction,
  verifyPhoneOTPAction,
  type RequestResult,
} from '@/lib/actions/phone-verification';

// 가입 폼에 끼워 넣는 전화번호 + 인증 입력. 인증 통과 시 onVerifiedChange로
// 상위 폼에 알림. 가입 버튼 활성/비활성에 사용. hidden input은 안 둠 —
// 부모 form이 native `name="phone"`을 그대로 픽업.
//
// requestAction으로 OTP 발송 액션을 주입할 수 있다. 기본은 가입용
// (미가입 번호 요구)이고, 계정 복구·통합 화면은 requestPhoneOtpForAccountAction
// (기존 번호 요구)을 넘긴다. 검증(verify)은 두 경우 동일.
export function PhoneVerificationField({
  errorMessage,
  onVerifiedChange,
  requestAction = requestPhoneVerificationAction,
  onPhoneInUse,
  initialPhone = '',
  lockPhone = false,
  help,
}: {
  errorMessage?: string;
  onVerifiedChange: (verified: boolean, phone: string) => void;
  requestAction?: (rawPhone: string) => Promise<RequestResult>;
  // 발송 요청이 "이미 가입된 번호"로 거절될 때 호출. 부모가 모달/안내를 처리
  // (예: 카카오 전용 계정이면 통합 유도). 제공되면 기본 빨간 텍스트는 생략.
  onPhoneInUse?: (kind: 'integratable' | 'registered', phone: string) => void;
  // 초기 전화번호 프리필(예: 통합 회원가입에서 넘어온 번호).
  initialPhone?: string;
  // 번호를 고정한다(회원 탈퇴). 대상 번호가 계정에 등록된 하나로 정해져 있는
  // 화면에서는 입력칸을 열어 둘 이유가 없다 — 고쳐 봐야 서버가 거절하고
  // (requestPhoneOtpForWithdrawAction), 그전에 임의 번호로 OTP 발송을 시도하게
  // 두는 것도 좋지 않다. initialPhone과 함께 쓴다.
  lockPhone?: boolean;
  // 입력칸 아래 안내 문구. 기본은 발송 경로 안내(phone.help). 아이디 찾기·계정 통합은
  // 미가입 번호에도 「발송됨」으로 응답하므로(requestPhoneOtpForAccountAction) 가입된
  // 번호로만 발송된다는 안내를 넘긴다.
  help?: string;
}) {
  const t = useTranslations();
  const [phone, setPhone] = useState(initialPhone);
  const [code, setCode] = useState('');
  // 인증번호 입력칸 노출 여부 — 발송 성공 이후 등장.
  const [otpOpen, setOtpOpen] = useState(false);
  const [verified, setVerified] = useState(false);
  // 인증된 phone snapshot. phone input을 다시 만지면 인증 무효화 판단에 사용.
  const verifiedPhoneRef = useRef<string | null>(null);
  const [pendingRequest, startRequest] = useTransition();
  const [pendingVerify, startVerify] = useTransition();
  // 발송 후 1분 쿨다운 카운트다운.
  const [cooldown, setCooldown] = useState(0);
  // OTP 요청 단계에서 받은 인라인 에러 (중복 가입 등). phone input 하단에
  // 이메일 중복 에러처럼 노출. phone을 다시 만지면 자동으로 사라짐.
  const [requestError, setRequestError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // 인증 완료 후 사용자가 전화번호를 수정하면 인증을 즉시 무효화.
  useEffect(() => {
    if (verified && verifiedPhoneRef.current !== phone) {
      setVerified(false);
      setOtpOpen(false);
      setCode('');
      verifiedPhoneRef.current = null;
      onVerifiedChange(false, phone);
    }
  }, [phone, verified, onVerifiedChange]);

  // 전화번호를 다시 만지면 직전 인라인 에러(중복 등)는 사라지게.
  useEffect(() => {
    setRequestError(null);
  }, [phone]);

  // 인증 통과 시점에 남아 있던 재발송 쿨다운은 더 이상 의미 없으니 즉시 종료.
  useEffect(() => {
    if (verified) setCooldown(0);
  }, [verified]);

  const onRequest = () => {
    setRequestError(null);
    startRequest(async () => {
      const result = await requestAction(phone);
      if (!result.ok) {
        // 쿨다운으로 거절된 경우(retryAfterSec)엔 빨간 텍스트 대신 발송 버튼을
        // 남은 시간 카운트다운 타이머로 전환한다(재발송 대기 버튼과 동일 UX).
        if (result.retryAfterSec && result.retryAfterSec > 0) {
          setCooldown(result.retryAfterSec);
          return;
        }
        // 이미 가입된 번호 → 부모가 모달/안내로 처리(통합 유도 등).
        if (result.phoneInUse && onPhoneInUse) {
          onPhoneInUse(result.phoneInUse, phone);
          return;
        }
        toast.error(result.error);
        setRequestError(result.error);
        return;
      }
      toast.success(t('phone.sendCodeToast'), {
        description: t('phone.sendCodeToastDesc'),
      });
      setOtpOpen(true);
      setCode('');
      setCooldown(60);
    });
  };

  const onVerify = () => {
    startVerify(async () => {
      const result = await verifyPhoneOTPAction(phone, code);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(t('phone.verifiedToast'));
      setVerified(true);
      verifiedPhoneRef.current = phone;
      onVerifiedChange(true, phone);
    });
  };

  const requestLabel = pendingRequest
    ? t('phone.requesting')
    : cooldown > 0
      ? t('phone.resendCountdown', { seconds: cooldown })
      : otpOpen
        ? t('phone.resend')
        : t('phone.requestCode');

  return (
    <div className="space-y-2">
      <Label htmlFor="phone">{t('signup.phone')}</Label>
      <div className="flex gap-2">
        {/* readOnly로 두면 폼이 phone을 그대로 제출함 (disabled는 FormData
            에서 제외되어 가입 시 phone이 빈 값으로 인식됨). */}
        <Input
          id="phone"
          name="phone"
          type="tel"
          required
          autoComplete="tel"
          placeholder="010-1234-5678"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          readOnly={verified || lockPhone}
          className={verified || lockPhone ? 'bg-muted/50' : undefined}
        />
        {!verified && (
          <Button
            type="button"
            variant="outline"
            onClick={onRequest}
            disabled={pendingRequest || cooldown > 0 || phone.replace(/\D/g, '').length < 10}
            className="shrink-0"
          >
            {requestLabel}
          </Button>
        )}
      </div>

      {otpOpen && !verified && (
        <div className="flex gap-2">
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder={t('phone.otpPlaceholder')}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          <Button
            type="button"
            onClick={onVerify}
            disabled={pendingVerify || code.length !== 6}
            className="shrink-0"
          >
            {pendingVerify ? t('phone.verifying') : t('phone.verify')}
          </Button>
        </div>
      )}

      {verified ? (
        <p className="text-success flex items-center gap-1 text-sm">
          <CheckCircle2 className="h-4 w-4" /> {t('phone.verified')}
        </p>
      ) : (
        <p className="text-muted-foreground text-xs">{help ?? t('phone.help')}</p>
      )}

      {(requestError ?? errorMessage) && (
        <p className="text-destructive text-sm">{requestError ?? errorMessage}</p>
      )}
    </div>
  );
}
