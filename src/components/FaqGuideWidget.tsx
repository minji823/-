'use client';

import { X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';

import { getFaqGuideAction, type FaqGuideResult } from '@/lib/actions/faq-guide';
import { trackEvent } from '@/lib/analytics/ga';

import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './ui/popover';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from './ui/sheet';
import { cn } from './ui/utils';

// The panel renders answers through CampaignBodyHtml, which pulls in BlockNote's
// stylesheets. Loading it lazily keeps that CSS (and the panel code) off every
// public page — the widget lives in the shared header — until someone opens it.
const FaqGuidePanel = dynamic(() => import('./FaqGuidePanel').then((m) => m.FaqGuidePanel), {
  ssr: false,
  loading: () => <div className="h-64 animate-pulse" />,
});

// 위젯 문구는 사이트 언어와 관계없이 한국어로 고정한다(2026-11-30 운영 결정 — 질문·답변이
// 한국어로만 관리된다). 그래서 i18n 메시지를 거치지 않는다.
const TITLE = '캠페인 허브 이용 안내';
const BUBBLE_TITLE = '이용 방법이 궁금하세요?';
const BUBBLE_BODY = '자주 묻는 질문을 확인해 보세요.';

// 메인페이지 헤더의 「캠페인 허브 이용 안내」(선택형 FAQ) 위젯.
//
// 헤더가 데스크톱 단(lg+)과 모바일 단(lg 미만)을 따로 그리므로 각 자리에 하나씩
// 놓이고, variant가 창 모양을 정한다 — 데스크톱은 아이콘 바로 아래 작은 창(Popover),
// 모바일은 화면 아래에서 올라오는 창(Sheet). 둘 다 바깥을 누르거나 X로 닫으면 창만
// 닫히고 보던 화면은 그대로다.
//
// 안내 말풍선은 X로 닫거나 위젯을 한 번 열면 사라지고, 위젯을 닫아도 다시 뜨지 않는다.
// 메인페이지에 다시 들어오면 또 보여야 한다(운영 결정).
// PublicShell이 메인페이지에서만 이 컴포넌트를 마운트하므로, 다른 화면으로 갔다
// 돌아오면 새로 마운트되며 상태가 초기화된다 — 저장소에 기억하지 않는 게 의도다.
export function FaqGuideWidget({ variant }: { variant: 'desktop' | 'mobile' }) {
  const [open, setOpenState] = useState(false);
  const [bubbleDismissed, setBubbleDismissed] = useState(false);
  // Opening the widget retires the bubble for this visit — it has done its job,
  // so closing the widget shouldn't bring the prompt back.
  //
  // Every closed → open transition is one `faq_guide_open` GA4 event (운영 요청
  // 2026-12-03: how many people open the guide, and how often). The icon and the
  // bubble both come through here and count alike. Sent from the handler rather
  // than an effect on `open`, so StrictMode's double-invoked effects can't
  // double-count, and the `!open` guard keeps a redundant open call from
  // counting twice. Closing (X, outside click, re-clicking the icon) sends
  // nothing. PC/mobile is left to GA's built-in device category.
  const setOpen = (next: boolean) => {
    if (next && !open) trackEvent('faq_guide_open');
    setOpenState(next);
    if (next) setBubbleDismissed(true);
  };
  // Fetched on first open and kept for the rest of this visit, so reopening the
  // widget is instant. The panel itself remounts per open and starts at the
  // category list again.
  const [data, setData] = useState<FaqGuideResult | null>(null);

  const load = async () => {
    const result = await getFaqGuideAction();
    // Only cache successes — a failed load should retry on the next open.
    if (result.ok) setData(result);
    return result;
  };

  // The title row is rendered here, not inside the lazily loaded panel: the
  // mobile Sheet needs its SheetTitle mounted with the dialog itself, or Radix
  // reports a dialog without a title while the panel chunk is still loading.
  const panel = (title: React.ReactNode, showClose: boolean) => (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        {title}
        {showClose && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="닫기"
            className="text-muted-foreground hover:text-foreground rounded p-1"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <FaqGuidePanel initial={data} load={load} onNavigate={() => setOpen(false)} />
    </>
  );

  const trigger = (
    <button
      type="button"
      aria-label={TITLE}
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors',
        'hover:bg-brand-blue/10 focus-visible:ring-brand-blue/50 focus-visible:ring-2 focus-visible:outline-none',
        open && 'bg-brand-blue/10',
      )}
    >
      <FaqGuideIcon className="h-6 w-6" />
    </button>
  );

  const bubble = !bubbleDismissed && (
    <GuideBubble
      align={variant === 'desktop' ? 'start' : 'end'}
      onOpen={() => setOpen(true)}
      onDismiss={() => setBubbleDismissed(true)}
    />
  );

  if (variant === 'mobile') {
    return (
      <div className="relative">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>{trigger}</SheetTrigger>
          <SheetContent
            side="bottom"
            aria-describedby={undefined}
            className="max-h-[85dvh] gap-0 rounded-t-2xl p-0"
          >
            {/* Drag-handle look from the 시안. Absolute so the title row stays
                level with the sheet's built-in X (top-4). */}
            <span
              aria-hidden
              className="bg-border absolute top-1.5 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full"
            />
            {panel(<SheetTitle className="text-base font-semibold">{TITLE}</SheetTitle>, false)}
          </SheetContent>
        </Sheet>
        {bubble}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="relative">
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          {bubble}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={8}
        aria-label={TITLE}
        className="flex max-h-[min(560px,calc(100dvh-96px))] w-[360px] flex-col overflow-hidden rounded-xl p-0"
      >
        {panel(<h2 className="text-base font-semibold">{TITLE}</h2>, true)}
      </PopoverContent>
    </Popover>
  );
}

// 아이콘 아래 안내 말풍선. 문구를 누르면 위젯이 열리고, X는 말풍선만 닫는다.
// 꼬리는 아이콘 가운데(32px 버튼의 16px 지점)를 가리킨다.
function GuideBubble({
  align,
  onOpen,
  onDismiss,
}: {
  align: 'start' | 'end';
  onOpen: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className={cn(
        'border-brand-blue/40 absolute top-full z-50 mt-2.5 flex w-max max-w-[calc(100vw-2rem)] items-start gap-2 rounded-xl border bg-white py-2.5 pr-2 pl-3.5 text-left shadow-lg dark:bg-neutral-900',
        align === 'start' ? '-left-2' : '-right-2',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'border-brand-blue/40 absolute -top-[6px] h-2.5 w-2.5 rotate-45 border-t border-l bg-white dark:bg-neutral-900',
          align === 'start' ? 'left-[19px]' : 'right-[19px]',
        )}
      />
      <button type="button" onClick={onOpen} className="text-left">
        <span className="block text-sm font-semibold">{BUBBLE_TITLE}</span>
        <span className="text-muted-foreground block text-xs">{BUBBLE_BODY}</span>
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="안내 닫기"
        className="text-muted-foreground hover:text-foreground -mt-0.5 rounded p-0.5"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

// 피그마 시안의 파란 말풍선 + 반짝이 별 아이콘. 브랜드 파랑(theme.css --brand-blue, 로고와 같은 색).
function FaqGuideIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path
        className="fill-brand-blue"
        d="M7 2h10a5 5 0 0 1 5 5v6a5 5 0 0 1-5 5H9.5L5 21.5v-3.9A5 5 0 0 1 2 13V7a5 5 0 0 1 5-5z"
      />
      <path
        fill="#fff"
        d="M12 5.3c.45 2.8 1.5 3.85 4.3 4.3-2.8.45-3.85 1.5-4.3 4.3-.45-2.8-1.5-3.85-4.3-4.3 2.8-.45 3.85-1.5 4.3-4.3z"
      />
    </svg>
  );
}
