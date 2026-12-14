'use client';

import { useRef, useState, useTransition } from 'react';

import { AgreementBlock } from '@/components/AgreementBlock';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { agreeToTermsAction } from '@/lib/actions/terms-consent';

// 약관 동의가 없는 기존 회원에게 로그인 후 한 번 받는 모달.
//
// 약관 제5조 ①이 동의를 이용계약 성립 요건으로 두는데, 카카오 가입 경로에는
// 동의 단계 자체가 없었고 이메일 가입도 동의 사실을 기록하지 않았다. 신규
// 가입은 절차 안에서 받도록 고쳤지만(2026-09-22), 이미 가입한 회원은 여기서
// 받는다. 전원이 통과하고 나면 이 모달은 약관 개정 시 재동의에만 쓰인다.
//
// **닫을 수 없다.** X 버튼이 없고 바깥 클릭으로도 닫히지 않는 AlertDialog를
// 쓰고, ESC까지 막아 「동의하고 계속하기」와 「로그아웃」만 남긴다. 동의는
// 받거나 안 받거나지 미루는 선택지가 없고, 닫을 수 있게 두면 페이지를 옮길
// 때마다 다시 떠서 더 나쁜 경험이 된다. 동의하지 않을 자유는 로그아웃으로
// 보장한다 — 로그아웃 후에도 캠페인 열람은 그대로 된다.
export function TermsConsentModal() {
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const logoutFormRef = useRef<HTMLFormElement>(null);

  return (
    <>
      <AlertDialog open>
        <AlertDialogContent onEscapeKeyDown={(e) => e.preventDefault()} className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>약관 동의가 필요합니다</AlertDialogTitle>
            <AlertDialogDescription>
              서비스를 계속 이용하시려면 필수 약관에 동의해주세요. <br />
              동의하지 않으셔도 불이익은 없으며, 로그아웃 후 캠페인 둘러보기는 그대로 이용하실 수
              있습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <form
            action={(formData) => {
              setError(null);
              startTransition(async () => {
                const result = await agreeToTermsAction(formData);
                if (!result.ok) setError(result.error);
              });
            }}
            className="space-y-4"
          >
            <AgreementBlock onChange={setAgreed} />

            {error && <p className="text-destructive text-sm">{error}</p>}

            <div className="flex flex-col gap-2">
              <Button type="submit" className="w-full" disabled={pending || !agreed}>
                {pending ? '처리 중…' : '동의하고 계속하기'}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={pending}
                onClick={() => logoutFormRef.current?.submit()}
              >
                로그아웃
              </Button>
            </div>
          </form>
        </AlertDialogContent>
      </AlertDialog>

      {/* 세션 쿠키 정리를 위해 라우트로 전송한다(303 redirect '/'). */}
      <form ref={logoutFormRef} action="/auth/logout" method="post" className="hidden" />
    </>
  );
}
