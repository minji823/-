'use client';

import { Copy, Info } from 'lucide-react';
import Image from 'next/image';
import { toast } from 'sonner';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { disclosureBannerFor } from '@/lib/disclosure-banner';

// 단계별 스크린샷은 추후 추가 — public/disclosure/guide/ 아래에 파일을 두고 여기
// image에 경로·원본 규격을 채우면 해당 단계 아래에 자동으로 렌더된다.
const GUIDE_STEPS: {
  text: string;
  image?: { src: string; width: number; height: number };
}[] = [
  { text: '위 [URL 복사] 버튼을 눌러 배너 이미지 주소를 복사합니다.' },
  { text: '블로그 편집기에서 본문 맨 위에 링크 버튼을 클릭합니다.' },
  { text: '복사한 URL을 붙여넣습니다.' },
  { text: '배너가 본문에 보이는지 확인한 뒤 발행합니다.' },
];

// 리턴 콘텐츠 작성 시 본문에 넣을 공정위 표기 배너를 미리보기와 함께 안내하고,
// 이미지 URL을 클립보드로 복사한다. 복사 API가 막힌 환경(비 HTTPS·권한 거부)에서도
// 손으로 긁어갈 수 있도록 URL은 readonly 입력에 항상 노출한다.
//
// 미리보기는 상대 경로로 띄우고 복사만 절대 URL로 하는데, 절대 URL은 항상 운영
// 도메인을 가리키기 때문이다 — 로컬에서 미리보기가 깨지지 않으면서, 복사되는 값은
// 어느 환경에서 눌러도 동일하다.
//
// 원고료를 지급하는 캠페인(paysFee)은 「원고료를 지급받아」 배너를, 나머지는 「서비스를
// 제공받아」 배너를 보여 준다(disclosureBannerFor).
export function DisclosureBannerCopy({ paysFee }: { paysFee: boolean }) {
  const banner = disclosureBannerFor(paysFee);
  const onCopy = () => {
    navigator.clipboard.writeText(banner.url).then(
      () => toast.success('배너 이미지 URL을 복사했습니다.'),
      () => toast.error('복사에 실패했습니다. 아래 URL을 직접 선택해 복사해주세요.'),
    );
  };

  return (
    // 바깥 여백·구분선은 이 섹션을 담는 쪽이 준다 — 여기서 border-t·pt를 들고
    // 있으면 배치 순서가 바뀔 때마다 이 파일을 고쳐야 한다.
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">스폰서 배너</h3>

      <div className="bg-muted flex justify-center rounded-md border p-2">
        {/* 원본 크기 그대로 — 325px 배너를 늘리면 흐려진다. */}
        <Image
          src={banner.path}
          alt={banner.text}
          width={banner.width}
          height={banner.height}
          className="h-auto max-w-full"
          unoptimized
        />
      </div>

      <div className="flex gap-2">
        <Input
          readOnly
          value={banner.url}
          onFocus={(e) => e.currentTarget.select()}
          aria-label="협찬 표기 배너 이미지 URL"
        />
        <Button type="button" variant="outline" onClick={onCopy} className="shrink-0">
          <Copy className="mr-2 h-4 w-4" />
          URL 복사
        </Button>
      </div>

      <p className="text-muted-foreground flex items-center gap-1 text-xs">
        <Info className="size-3" />
        <b>URL 복사</b> 버튼을 눌러 포스팅 최상단에 붙여넣어 주세요.
      </p>

      {/* 보조 정보라 기본은 접어둔다. 트리거는 푸터 사업자정보와 같은 결의
          작은 텍스트 링크로 — 제출 폼 옆에서 시선을 뺏지 않게. */}
      <Accordion type="single" collapsible>
        <AccordionItem value="blog-guide" className="border-b-0">
          <AccordionTrigger className="text-muted-foreground hover:text-foreground ml-auto w-fit flex-none items-center gap-1 py-0 text-xs [&>svg]:size-3.5 [&>svg]:translate-y-0">
            배너 삽입 가이드
          </AccordionTrigger>
          <AccordionContent className="pt-3 pb-0">
            <ol className="bg-muted/50 space-y-2.5 rounded-md border p-3">
              {GUIDE_STEPS.map((step, i) => (
                <li key={step.text} className="flex gap-2.5">
                  <span className="bg-background text-muted-foreground grid aspect-square size-5 shrink-0 place-items-center rounded-full border text-xs tabular-nums">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-muted-foreground text-sm leading-5">{step.text}</p>
                    {step.image && (
                      <Image
                        src={step.image.src}
                        alt=""
                        width={step.image.width}
                        height={step.image.height}
                        className="h-auto max-w-full rounded border"
                      />
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </section>
  );
}
