import { AlertCircle, Download, FileText } from 'lucide-react';
import Image, { type StaticImageData } from 'next/image';

import { Button } from '@/components/ui/button';
import {
  PRIVACY_CONSENT_FORM_AVAILABLE,
  PRIVACY_CONSENT_FORM_FILENAME,
  PRIVACY_CONSENT_FORM_PATH,
} from '@/lib/domain';

import signAfterPrintImg from '../../public/guides/privacy-consent/sign-after-print.jpg';
import signImageInsertImg from '../../public/guides/privacy-consent/sign-image-insert.jpg';

// 개인정보활용동의서 빈 양식 다운로드 + 자필 서명 안내 (2026-08-10 회의: "리턴 제출
// 화면에 개인정보활용동의서 다운로드 버튼 추가"). 기자단 캠페인에서만 보인다.
//
// 2026-11 운영 요청: 전자서명·타이핑한 이름으로 낸 동의서가 많아 재제출 요청이
// 반복됐다. 글자 위주의 「제출 방법 (택1)」 안내를 빨간 강조 상자 + 그림이 있는
// 방법 카드 두 장으로 바꿨다. 위치도 「콘텐츠 작성 자료」에서 「후기 URL 및 관련
// 자료 제출」 맨 위(동의서 첨부 칸 바로 위)로 옮겼다 — 안내를 읽은 직후 바로
// 그 아래 칸에 올리게 하려는 것이다.
//
// 양식 파일은 담당부서에서 전달받아 public/documents에 들어가 있다. 갱신본으로
// 교체할 때 파일이 잠시 없으면 눌러도 404가 나므로, AVAILABLE 플래그로 버튼과
// 안내 문구를 갈라 둔다(플래그 off면 「준비 중」 문구만 노출).
//
// 같은 오리진 파일이라 <a download>가 그대로 동작한다(Blob 우회가 필요 없다).
export function PrivacyConsentDownload() {
  if (!PRIVACY_CONSENT_FORM_AVAILABLE) {
    return (
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">개인정보활용동의서</h3>
        <div className="text-muted-foreground flex items-start gap-2 text-sm">
          <FileText className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            동의서 양식 준비 중입니다. 양식이 등록되면 이 자리에서 내려받을 수 있습니다. 급한 경우
            1:1 문의로 요청해주세요.
          </span>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <Button asChild variant="outline" size="sm" className="self-start">
        {/* 저장 경로는 ASCII, 사용자가 받는 이름은 한글 — download 속성이
            정확히 이 용도다(같은 오리진이라 그대로 동작한다). */}
        <a href={PRIVACY_CONSENT_FORM_PATH} download={PRIVACY_CONSENT_FORM_FILENAME}>
          <Download className="mr-1 h-4 w-4" />
          개인정보활용동의서 다운로드
        </a>
      </Button>

      <div className="border-destructive/30 bg-destructive/5 flex flex-col gap-3 rounded-lg border p-3 sm:p-4">
        <div className="flex items-start gap-2">
          <AlertCircle className="text-destructive mt-0.5 h-5 w-5 shrink-0" />
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold">
              <span className="text-destructive">개인정보활용동의서</span>, 반드시 자필 서명 후
              제출해주세요!
            </p>
            <p className="text-muted-foreground text-xs">
              다운로드 받은 동의서에 반드시 펜으로 직접 서명해 주세요. 전자서명 및 타이핑한 이름은
              인정되지 않습니다.
            </p>
          </div>
        </div>

        {/* PC에서는 나란히, 좁은 화면에서는 위아래로 놓는다. */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <SignMethodCard
            title="방법 1. 출력 후 자필 서명"
            image={signAfterPrintImg}
            imageAlt="출력한 동의서에 펜으로 서명하는 모습"
            steps={[
              '동의서 다운로드',
              '종이에 출력',
              '본인이 직접 서명',
              '서명한 서류를 촬영하거나 스캔하여 업로드',
            ]}
          />
          <SignMethodCard
            title="방법 2. 자필 서명 이미지 삽입"
            image={signImageInsertImg}
            imageAlt="흰 종이에 펜으로 직접 쓴 서명"
            steps={[
              '흰 종이에 펜으로 직접 서명',
              '서명을 촬영',
              '서명 부분만 잘라 이미지로 저장',
              '동의서에 삽입하여 PDF로 저장 후 업로드',
            ]}
          />
        </div>
      </div>
    </section>
  );
}

function SignMethodCard({
  title,
  image,
  imageAlt,
  steps,
}: {
  title: string;
  image: StaticImageData;
  imageAlt: string;
  steps: string[];
}) {
  return (
    <div className="bg-background flex flex-col gap-3 rounded-md border p-3">
      <p className="bg-primary/10 text-primary self-center rounded-full px-3 py-1 text-xs font-semibold">
        {title}
      </p>
      <div className="flex items-center gap-3">
        {/* 원본은 800px JPG(60KB 안팎, 3x 화면까지 여유)지만 카드 안에서는 작게만
            쓰므로 sizes로 작은 후보를 받게 한다(next/image가 리사이즈·WebP 변환). */}
        <Image
          src={image}
          alt={imageAlt}
          sizes="160px"
          className="aspect-[4/3] w-2/5 shrink-0 rounded-md object-cover"
        />
        <ol className="flex flex-col gap-1.5 text-xs">
          {steps.map((step, i) => (
            <li key={step} className="flex items-start gap-1.5">
              <span className="bg-primary text-primary-foreground flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
