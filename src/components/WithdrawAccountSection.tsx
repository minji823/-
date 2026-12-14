'use client';

import { useCallback, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { PhoneVerificationField } from '@/components/PhoneVerificationField';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { withdrawMyAccountAction } from '@/lib/actions/account';
import { requestPhoneOtpForWithdrawAction } from '@/lib/actions/phone-verification';

// 내정보 하단의 회원 탈퇴 섹션. 확인 모달에서 본인 인증 + 동의 체크를 모두
// 통과해야 탈퇴 액션을 호출하고, 성공하면 로그아웃 라우트로 폼 전송해 세션
// 쿠키를 정리하며 홈으로 이동한다.
//
// 되돌릴 수 없는 조작이라 동의 체크박스만으로는 부족하다 — 세션만 있으면
// 남의 계정을 지울 수 있다. 등록된 본인 번호로 받은 OTP가 소유 증명이다.
export function WithdrawAccountSection({ phone }: { phone: string | null }) {
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [verified, setVerified] = useState(false);
  const [pending, startTransition] = useTransition();
  const logoutFormRef = useRef<HTMLFormElement>(null);

  // 필드의 useEffect 의존성에 들어가므로 안정된 참조여야 한다.
  const onVerifiedChange = useCallback((v: boolean) => setVerified(v), []);

  const onConfirm = () => {
    startTransition(async () => {
      const result = await withdrawMyAccountAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('탈퇴가 완료되었습니다. 이용해주셔서 감사합니다.');
      // 세션 쿠키 정리 + 홈으로 (로그아웃 라우트가 303 redirect '/').
      logoutFormRef.current?.submit();
    });
  };

  return (
    <>
      <Card className="border-destructive/30">
        <CardHeader>
          <CardTitle className="text-destructive text-base">회원 탈퇴</CardTitle>
          <CardDescription>
            본인 인증 후 탈퇴할 수 있습니다. 탈퇴하면 계정이 즉시 비활성화 되며, 24시간 이내 동일한
            전화번호로 재가입할 수 없습니다.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => setOpen(true)}>
            회원 탈퇴
          </Button>
        </CardContent>
      </Card>

      <AlertDialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            setAgreed(false);
            setVerified(false);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>정말 탈퇴하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription>
              탈퇴 후에는 이 계정으로 로그인할 수 없습니다. 캠페인 신청 내역은 운영 기록으로 남으며,
              24시간이 지나면 동일한 전화번호로 다시 가입할 수 있습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {/* 필드는 인증 여부·쿨다운·OTP 입력을 내부 state로 들고 있다. 닫았다
              열면 초기화되도록 remount 한다. 번호는 계정에 등록된 본인 번호로
              고정한다(lockPhone) — 탈퇴는 이 계정의 소유를 증명하는 절차라
              대상 번호가 하나로 정해져 있다. 서버도 같은 검사를 한다:
              requestPhoneOtpForWithdrawAction은 본인 번호가 아니면 발송을
              거절하고, withdrawMyAccountAction은 profile.phone의 인증만 본다. */}
          <div className="py-2">
            <PhoneVerificationField
              key={open ? 'open' : 'closed'}
              initialPhone={phone ?? ''}
              lockPhone
              requestAction={requestPhoneOtpForWithdrawAction}
              onVerifiedChange={onVerifiedChange}
            />
          </div>
          <div className="flex items-center gap-2 py-2">
            <Checkbox
              id="withdraw-agree"
              checked={agreed}
              onCheckedChange={(c) => setAgreed(c === true)}
            />
            <Label htmlFor="withdraw-agree" className="text-sm font-normal">
              위 내용을 확인했으며 탈퇴에 동의합니다.
            </Label>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>취소</AlertDialogCancel>
            <AlertDialogAction
              disabled={!agreed || !verified || pending}
              onClick={(e) => {
                // 액션 완료 후 직접 폼 전송해야 하므로 기본 닫힘을 막는다.
                e.preventDefault();
                onConfirm();
              }}
              className="bg-destructive hover:bg-destructive/90"
            >
              {pending ? '처리 중…' : '탈퇴하기'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 탈퇴 성공 시 세션 정리를 위해 전송하는 숨김 로그아웃 폼. */}
      <form ref={logoutFormRef} action="/auth/logout" method="post" className="hidden" />
    </>
  );
}
