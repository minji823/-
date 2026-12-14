'use client';

import { useState, useTransition } from 'react';

import { completeOnboardingAction } from '@/app/(public)/onboarding/actions';
import { AgreementBlock } from '@/components/AgreementBlock';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { abandonKakaoMergeAction, mergeKakaoIntoExistingAction } from '@/lib/actions/account-merge';

// OAuth (Kakao) 가입자가 첫 진입 시 잠깐 들르는 화면. 입점사 기능 비활성
// 단계라 가입 유형 UI는 가리고 인플루언서로 고정. 이름만 확인/수정.
// showMerge=true면 이름 입력 대신 "기가입 계정 통합"만 노출한다 — 그 번호는 이미
// 기존 회원 것이라 새 계정을 만들 선택지가 없다(통합 아니면 취소).
export function OnboardingForm({
  defaultName,
  next,
  showMerge = false,
  blocked = false,
}: {
  defaultName: string;
  next?: string;
  showMerge?: boolean;
  // 회원 전용 화면·동작에 접근하려다 가드에 막혀 넘어온 경우.
  //
  // 이 값으로 문구만 바꾼다. 처음 넘어온 사람은 "왜 통합 화면이 떴는지"를 몰라
  // 상황 설명이 먼저 필요하고, 막혀서 돌아온 사람은 이미 한 번 봤으므로 같은
  // 설명을 되풀이하는 대신 "지금 통합을 마쳐야 쓸 수 있다"고 바로 말해야 한다.
  blocked?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [merging, startMerge] = useTransition();
  // 약관 2종 동의 여부. 제출 버튼 활성화용이고, 실제 검사는 서버가 한다.
  const [agreed, setAgreed] = useState(false);

  if (showMerge) {
    return (
      <Card>
        <CardHeader>
          {blocked ? (
            <>
              <CardTitle>계정 통합을 진행해주세요</CardTitle>
              <CardDescription>
                지원·고객센터·마이페이지는 계정 통합을 마친 뒤에 이용할 수 있어요. 통합하면
                카카오·이메일 양쪽으로 같은 계정에 로그인할 수 있습니다.
              </CardDescription>
            </>
          ) : (
            <>
              <CardTitle>이미 가입된 계정이 있어요</CardTitle>
              <CardDescription>
                카카오 계정의 휴대폰 번호로 이미 가입된 계정이 있어 새 계정은 만들 수 없습니다. 이
                카카오 로그인을 기존 계정에 통합하면 카카오·이메일 양쪽으로 같은 계정에 로그인할 수
                있어요.
              </CardDescription>
            </>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {error && <p className="text-destructive text-sm">{error}</p>}
          <Button
            className="w-full"
            disabled={merging}
            onClick={() => {
              setError(null);
              startMerge(async () => {
                // 성공 시 서버 액션이 /login으로 redirect한다.
                const result = await mergeKakaoIntoExistingAction();
                if (!result.ok) setError(result.error);
              });
            }}
          >
            {merging ? '통합 중...' : '통합하기'}
          </Button>
          <Button
            variant="outline"
            className="w-full"
            disabled={merging}
            onClick={() => {
              setError(null);
              startMerge(async () => {
                // 임시 카카오 계정을 남기지 않고 로그아웃 → /login으로 redirect.
                const result = await abandonKakaoMergeAction();
                if (!result.ok) setError(result.error);
              });
            }}
          >
            취소하고 로그아웃
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>가입을 완료해주세요</CardTitle>
        <CardDescription>
          {blocked
            ? '지원·고객센터·마이페이지는 가입을 완료한 뒤에 이용할 수 있어요. 이름 확인과 약관 동의만 하면 바로 시작할 수 있습니다.'
            : '이름 확인과 약관 동의만 하면 바로 시작할 수 있어요.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          action={(formData) => {
            setError(null);
            startTransition(async () => {
              const result = await completeOnboardingAction(formData);
              if (!result.ok) setError(result.error);
            });
          }}
          className="space-y-4"
        >
          {next ? <input type="hidden" name="next" value={next} /> : null}
          <div className="space-y-2">
            <Label htmlFor="name">이름 (또는 닉네임)</Label>
            <Input id="name" name="name" required defaultValue={defaultName} />
          </div>

          {/* 카카오 가입에도 약관 동의가 필요하다 — 이메일 가입(/signup)과 같은
              블록을 쓴다. 여기가 카카오 가입의 마지막 단계이고, 동의 없이는
              completeOnboardingAction이 거절해 계정이 완성되지 않는다. */}
          <AgreementBlock onChange={setAgreed} />

          {error && <p className="text-destructive text-sm">{error}</p>}

          <Button type="submit" className="w-full" disabled={pending || !agreed}>
            {pending ? '저장 중...' : '계속하기'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
