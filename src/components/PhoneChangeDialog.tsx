'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { PhoneVerificationField } from '@/components/PhoneVerificationField';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { requestPhoneOtpForChangeAction } from '@/lib/actions/phone-verification';
import { changeMyPhoneAction } from '@/lib/actions/profile';
import { formatKoreanMobile } from '@/lib/phone';

// 마이페이지 전화번호 변경. 인라인이 아니라 다이얼로그인 이유 둘:
//
//  1) ProfileEditView 본문 전체가 하나의 <form>인데 PhoneVerificationField는
//     `<Input name="phone" required>`를 렌더한다. 인라인이면 그 required가 소셜 URL
//     저장의 네이티브 검증을 막는다. DialogContent는 body로 포털되므로 필드가 폼
//     DOM 밖에 놓여 문제가 사라진다 — 공용 컴포넌트를 손대지 않아도 된다.
//  2) 소셜 URL 저장은 외부 크롤링이 끼어 네트워크 사정으로 실패할 수 있고, 번호
//     변경은 모든 알림톡 수신처를 바꾸는 즉시 확정 조작이다. 한 버튼에 묶으면
//     유튜브 조회 실패로 번호 변경이 롤백되는 무관한 결합이 생긴다.
export function PhoneChangeDialog({
  open,
  onOpenChange,
  currentPhone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentPhone: string | null;
}) {
  const router = useRouter();
  // 인증을 통과한 번호. 필드에서 번호를 다시 만지면 null로 되돌아온다.
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // 필드의 useEffect 의존성에 들어가므로 안정된 참조여야 한다.
  const onVerifiedChange = useCallback((verified: boolean, phone: string) => {
    setVerifiedPhone(verified ? phone : null);
    setError(null);
  }, []);

  const onSave = () => {
    if (!verifiedPhone) return;
    setError(null);
    startTransition(async () => {
      const result = await changeMyPhoneAction(verifiedPhone);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success('전화번호를 변경했습니다.');
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>전화번호 변경</DialogTitle>
          <DialogDescription>
            현재 번호는 {currentPhone ? formatKoreanMobile(currentPhone) : '미등록'}입니다. 변경하면
            이후 모든 알림톡이 새 번호로 발송됩니다.
          </DialogDescription>
        </DialogHeader>

        {/* 필드는 인증 여부·쿨다운·OTP 입력을 내부 state로 들고 있다. 닫았다 열면
            초기화되도록 remount 한다. initialPhone은 비워 둔다 — 현재 번호를
            채우면 첫 「인증 요청」이 "현재 등록된 번호와 같습니다"로 거절된다. */}
        <PhoneVerificationField
          key={open ? 'open' : 'closed'}
          requestAction={requestPhoneOtpForChangeAction}
          onVerifiedChange={onVerifiedChange}
        />

        {error && <p className="text-destructive text-sm">{error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button type="button" onClick={onSave} disabled={!verifiedPhone || pending}>
            {pending ? '변경 중...' : '변경'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
