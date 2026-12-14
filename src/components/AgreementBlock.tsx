'use client';

import { ExternalLink } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

// 가입 동의 블록. 가입 경로가 셋이라(이메일 가입 /signup, 카카오 가입 /onboarding,
// 기가입자 소급 모달) 문구·링크가 갈리지 않도록 한 컴포넌트로 묶는다. 한쪽만
// 법무 검토를 반영하는 사고를 막는 게 목적이다.
//
// 상태는 내부에 두고 hidden input으로 흘린다. 부모가 form이면 서버 액션이
// FormData로 받고, 제출 버튼 활성화처럼 부모가 값을 알아야 하면 onChange로 받는다.

// 동의 항목 정의. name이 곧 FormData 키이고, 서버 액션이 같은 이름으로 검사한다.
// href가 없는 항목은 「자세히보기」 없이 체크박스만 나온다(만 14세 확인처럼 별도
// 전문이 없는 항목).
//
// 전부 필수다. 선택 동의(마케팅 수신 등)는 활용 계획이 없어 두지 않기로 했다
// (2026-09-22). 나중에 필요해지면 선택 목록을 따로 두고, 전체 동의 라벨에
// "선택 항목 포함"을 밝혀야 한다 — 밝히지 않으면 필수만 켜지는 줄 알고 눌렀다가
// 선택까지 동의되는 셈이 된다.
interface Agreement {
  name: string;
  labelKey: string;
  href?: string;
}

const REQUIRED: Agreement[] = [
  { name: 'agreeTerms', labelKey: 'signup.agreeTerms', href: '/terms' },
  { name: 'agreePrivacy', labelKey: 'signup.agreePrivacy', href: '/privacy-consent' },
  // 이용약관 제6조 ①(7)이 만 14세 미만의 신청을 거절 사유로 두는데 확인 절차가
  // 없었다. 휴대폰 OTP는 번호 소유 확인이라 나이를 알 수 없어, 우선 자기 확인
  // 방식으로 근거를 만든다(2026-09-22 담당 부서 확인). 실제 연령 검증이 필요해지면
  // 본인확인 서비스(PASS 등) 연동이 별건으로 따라온다.
  { name: 'agreeAge', labelKey: 'signup.agreeAge' },
];

export function AgreementBlock({
  errorMessage,
  onChange,
}: {
  errorMessage?: string;
  // 항목이 전부 동의됐는지. 제출 버튼 활성화에 쓴다.
  onChange?: (allAgreed: boolean) => void;
}) {
  const t = useTranslations();
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  const isOn = (name: string) => checked[name] === true;
  const allAgreed = REQUIRED.every((a) => isOn(a.name));

  const apply = (next: Record<string, boolean>) => {
    setChecked(next);
    onChange?.(REQUIRED.every((a) => next[a.name] === true));
  };

  const toggleOne = (name: string, value: boolean) => apply({ ...checked, [name]: value });

  const toggleAll = (value: boolean) =>
    apply(Object.fromEntries(REQUIRED.map((a) => [a.name, value])));

  return (
    <div className="border-border space-y-3 rounded-md border p-3">
      {/* hidden inputs — 서버 액션이 FormData로 읽어 다시 검사한다. */}
      {REQUIRED.map((a) => (
        <input key={a.name} type="hidden" name={a.name} value={isOn(a.name) ? '1' : ''} />
      ))}

      <label className="flex cursor-pointer items-center gap-2">
        <Checkbox
          id="agree-all"
          checked={allAgreed}
          onCheckedChange={(v) => toggleAll(v === true)}
        />
        <span className="text-sm font-medium">{t('signup.agreeAll')}</span>
      </label>

      <div className="space-y-2 border-t pt-3">
        {REQUIRED.map((a) => (
          <AgreementRow
            key={a.name}
            id={a.name}
            checked={isOn(a.name)}
            onChange={(v) => toggleOne(a.name, v)}
            label={t(a.labelKey)}
            detailHref={a.href}
          />
        ))}
      </div>

      {errorMessage && <p className="text-destructive text-sm">{errorMessage}</p>}
    </div>
  );
}

function AgreementRow({
  id,
  checked,
  onChange,
  label,
  detailHref,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  // 없으면 「자세히보기」를 그리지 않는다 — 전문이 따로 없는 항목.
  detailHref?: string;
}) {
  const t = useTranslations();
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <label htmlFor={id} className="flex cursor-pointer items-center gap-2 text-sm">
        <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
        <span>{label} *</span>
      </label>
      {detailHref && (
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="text-muted-foreground h-7 shrink-0 px-2 text-xs"
        >
          <Link href={detailHref} target="_blank" rel="noopener noreferrer">
            {t('signup.viewDetails')}
            <ExternalLink className="ml-1 h-3 w-3" />
          </Link>
        </Button>
      )}
    </div>
  );
}
