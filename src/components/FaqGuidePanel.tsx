'use client';

import { ArrowLeft, ChevronRight, MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';

import type { FaqGuideResult } from '@/lib/actions/faq-guide';
import { gaParamValue, trackEvent } from '@/lib/analytics/ga';
import type { FaqGuideCategory } from '@/lib/domain';

import { CampaignBodyHtml } from './CampaignBodyHtml';
import { cn } from './ui/utils';

// 「캠페인 허브 이용 안내」 창의 내용. 대분류 → 질문 → 답변 세 화면을 오가고, 자유 입력은
// 없다. 모든 화면 맨 아래에 「1:1 문의 바로가기」가 있어 고객센터 1:1 문의로 보낸다
// (/support/inquiry가 비로그인 고객을 로그인으로 돌리는 기존 동작을 그대로 탄다).
//
// 제목 줄(제목·닫기)은 FaqGuideWidget이 그린다. 되돌아가기는 그 아래 경로 표시(「전체 분류 › 대분류」) 하나로 한다. 예전에는 위쪽
// 「전체 분류」와 답변 아래 「질문 목록으로」가 비슷한 모양으로 위아래에 있어 어느 쪽이
// 어디로 가는지 헷갈렸다. 경로 표시는 스크롤 영역 밖에 있어 긴 답변을 읽다가도 보인다.
//
// FaqGuideWidget이 next/dynamic으로 불러온다 — 이 파일이 CampaignBodyHtml을 통해
// BlockNote 스타일시트를 끌고 오기 때문이다.

type Step =
  | { kind: 'categories' }
  | { kind: 'questions'; categoryKey: string }
  | { kind: 'answer'; categoryKey: string; questionId: string };

export function FaqGuidePanel({
  initial,
  load,
  onNavigate,
}: {
  // Data the widget already fetched on an earlier open (null on the first one).
  initial: FaqGuideResult | null;
  load: () => Promise<FaqGuideResult>;
  // Called when a link leaves the page, so the widget can close behind it.
  onNavigate: () => void;
}) {
  const [result, setResult] = useState<FaqGuideResult | null>(initial);
  const [step, setStep] = useState<Step>({ kind: 'categories' });

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    void load().then((r) => {
      if (!cancelled) setResult(r);
    });
    return () => {
      cancelled = true;
    };
    // Load once per open; `initial`/`load` are stable for this mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categories = result?.ok ? result.categories : [];
  const category =
    step.kind === 'categories' ? undefined : categories.find((c) => c.key === step.categoryKey);
  const question =
    step.kind === 'answer' ? category?.questions.find((q) => q.id === step.questionId) : undefined;
  const toCategories = () => setStep({ kind: 'categories' });
  // One level up: answer → its question list, question list → categories.
  const goBack = () =>
    step.kind === 'answer'
      ? setStep({ kind: 'questions', categoryKey: step.categoryKey })
      : toCategories();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {category && (
        <Breadcrumb
          items={[
            { label: '전체 분류', onClick: toCategories },
            {
              label: category.name,
              // Clickable only from an answer — on the question list it's where we are.
              onClick:
                step.kind === 'answer'
                  ? () => setStep({ kind: 'questions', categoryKey: category.key })
                  : undefined,
            },
          ]}
        />
      )}

      {/* Keyed by step so each screen starts scrolled to the top. */}
      <div
        key={step.kind === 'answer' ? step.questionId : step.kind}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
      >
        {result === null ? (
          <LoadingList />
        ) : !result.ok ? (
          <Notice>안내를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.</Notice>
        ) : !category ? (
          <CategoryList
            categories={categories}
            onSelect={(key) => setStep({ kind: 'questions', categoryKey: key })}
          />
        ) : (
          <>
            <BackButton onClick={goBack} />
            {step.kind === 'answer' && question ? (
              <article>
                <h3 className="flex items-start gap-2 text-[15px] leading-snug font-semibold">
                  <span
                    aria-hidden
                    className="bg-brand-blue mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                  >
                    Q
                  </span>
                  <span className="min-w-0 break-keep">{question.question}</span>
                </h3>
                {question.answerHtml ? (
                  <div className="faq-guide-answer bg-muted/60 mt-3 rounded-xl px-4 py-3.5">
                    <CampaignBodyHtml html={question.answerHtml} />
                  </div>
                ) : (
                  <p className="text-muted-foreground bg-muted/60 mt-3 rounded-xl px-4 py-3.5 text-sm">
                    등록된 답변이 없습니다.
                  </p>
                )}
              </article>
            ) : (
              <ul className="space-y-2">
                {category.questions.map((q) => (
                  <li key={q.id}>
                    <RowButton
                      onClick={() => {
                        trackQuestionClick(category.name, q.question);
                        setStep({ kind: 'answer', categoryKey: category.key, questionId: q.id });
                      }}
                    >
                      {q.question}
                    </RowButton>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="border-t px-4 py-3">
        <Link
          href="/support/inquiry"
          onClick={onNavigate}
          className="text-brand-blue hover:bg-brand-blue/5 flex w-full items-center justify-center gap-1.5 rounded-md border py-2 text-sm font-medium"
        >
          <MessageCircle className="h-4 w-4" />
          1:1 문의 바로가기
        </Link>
      </div>
    </div>
  );
}

// One `faq_guide_question_click` GA4 event per question opened from the list
// (운영 요청 2026-12-03: clicks per question). Only this click counts. Picking a
// category, 「뒤로」, the breadcrumb and 「1:1 문의 바로가기」 send nothing, so going
// back and opening the same question again counts once more. The question text
// is the report key (an edited question shows up as a new row), and both values
// are cut to GA's 100-character limit. They are admin-authored FAQ copy, never
// user input. They appear in reports only once registered as event-scoped
// custom dimensions in GA4 (관리 → 맞춤 정의).
function trackQuestionClick(categoryName: string, question: string) {
  trackEvent('faq_guide_question_click', {
    faq_category: gaParamValue(categoryName),
    faq_question: gaParamValue(question),
  });
}

// 제목 아래 경로 표시. 누를 수 있는 단계는 브랜드 파랑, 지금 보고 있는 단계는 굵은 본문색.
// 글자 크기는 13px로, 제목(16px)과 목록·답변(14px)보다 한 단계 아래인 보조 정보다.
// 크기를 <ol>이 아니라 각 항목에 직접 준다 — theme.css의 base 규칙이 모든 <button>을
// 16px로 잡아서, 부모에 준 크기는 버튼에 상속되지 않는다.
const CRUMB_TEXT = 'text-[13px] leading-5';

function Breadcrumb({ items }: { items: { label: string; onClick?: () => void }[] }) {
  return (
    <nav aria-label="현재 위치" className="bg-muted/40 border-b px-4 py-2">
      <ol className="flex min-w-0 items-center gap-1">
        {items.map((item, i) => (
          <li key={i} className="flex min-w-0 items-center gap-1">
            {i > 0 && (
              <ChevronRight aria-hidden className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
            )}
            {item.onClick ? (
              <button
                type="button"
                onClick={item.onClick}
                className={cn(
                  CRUMB_TEXT,
                  'text-brand-blue focus-visible:ring-brand-blue/50 block max-w-full truncate rounded font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none',
                )}
              >
                {item.label}
              </button>
            ) : (
              <span aria-current="page" className={cn(CRUMB_TEXT, 'block truncate font-semibold')}>
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

// 경로 표시 바로 아래, 내용 맨 위의 「뒤로」. 한 단계 위로만 간다. 경로 표시(파란 글씨 링크)와
// 헷갈리지 않게 화살표 + 회색 글씨로 모양을 달리한다. 13px는 경로 표시와 같은 보조 정보
// 크기이고, theme.css base 규칙이 <button>을 16px로 잡으므로 버튼에 직접 준다.
function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-brand-blue/50 mb-3 -ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-[13px] leading-5 font-medium focus-visible:ring-2 focus-visible:outline-none"
    >
      <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
      뒤로
    </button>
  );
}

function CategoryList({
  categories,
  onSelect,
}: {
  categories: FaqGuideCategory[];
  onSelect: (key: string) => void;
}) {
  return (
    <>
      <p className="mb-3 text-sm font-semibold">어떤 도움이 필요하신가요?</p>
      {categories.length === 0 ? (
        <Notice>아직 등록된 안내가 없습니다. 궁금한 점은 1:1 문의로 남겨 주세요.</Notice>
      ) : (
        <ul className="space-y-2">
          {categories.map((c) => (
            <li key={c.key}>
              <RowButton onClick={() => onSelect(c.key)}>{c.name}</RowButton>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RowButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'bg-muted/60 flex w-full items-center justify-between gap-2 rounded-md px-3 py-2.5 text-left text-sm',
        'hover:bg-brand-blue/10 focus-visible:ring-brand-blue/50 focus-visible:ring-2 focus-visible:outline-none',
      )}
    >
      <span>{children}</span>
      <ChevronRight className="text-muted-foreground h-4 w-4 shrink-0" />
    </button>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground py-6 text-center text-sm">{children}</p>;
}

function LoadingList() {
  return (
    <ul className="space-y-2" aria-busy>
      {Array.from({ length: 5 }, (_, i) => (
        <li key={i} className="bg-muted h-10 animate-pulse rounded-md" />
      ))}
    </ul>
  );
}
