'use client';

import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { searchSuggestAction } from '@/lib/actions/search';
import { THEMES } from '@/lib/domain';
import type { CampaignSuggestion } from '@/lib/queries/campaigns';

import { Button } from './ui/button';
import { cn } from './ui/utils';

// Inline-expanding search entry for the GNB. Collapsed to a Search icon;
// clicking expands an input. While typing, a debounced autocomplete shows
// matching campaigns (click → detail). Submitting (Enter) goes to the full
// /search results. When empty, suggested searches reuse translated theme
// labels so no extra content keys are needed.
export function GnbSearch() {
  const t = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Track which query the results correspond to so we don't flash "no results"
  // during the debounce window before the current query has actually been
  // searched.
  const [result, setResult] = useState<{ q: string; items: CampaignSuggestion[] } | null>(null);
  // Keyboard-highlighted suggestion (↑/↓); -1 = none.
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const trimmed = query.trim();
  const items = result?.items ?? [];
  const settled = result?.q === trimmed;

  // 확장되면 입력창에 포커스.
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // 바깥 클릭 시 닫기.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  // 디바운스 자동완성. 빈 입력이면 fetch하지 않는다(렌더가 trimmed==='' 분기로
  // 추천검색어를 보여줌). 언마운트/재입력 시 stale 응답은 ignore 플래그로 버린다.
  useEffect(() => {
    if (!trimmed) return;
    let ignore = false;
    const id = setTimeout(() => {
      searchSuggestAction(trimmed)
        .then((r) => {
          if (!ignore) setResult({ q: trimmed, items: r });
        })
        .catch(() => {
          if (!ignore) setResult({ q: trimmed, items: [] });
        });
    }, 250);
    return () => {
      ignore = true;
      clearTimeout(id);
    };
  }, [trimmed]);

  function goSearch(q: string) {
    const value = q.trim();
    if (!value) return;
    reset();
    router.push(`/search?q=${encodeURIComponent(value)}`);
  }

  function goCampaign(id: string) {
    reset();
    router.push(`/campaigns/${id}`);
  }

  function reset() {
    setOpen(false);
    setQuery('');
    setResult(null);
  }

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('nav.search')}
        onClick={() => setOpen(true)}
      >
        <Search className="h-5 w-5" />
      </Button>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          goSearch(query);
        }}
      >
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(-1); // 입력이 바뀌면 하이라이트 초기화
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setOpen(false);
                return;
              }
              if (items.length === 0) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => (i + 1) % items.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => (i <= 0 ? items.length - 1 : i - 1));
              } else if (e.key === 'Enter' && activeIndex >= 0 && activeIndex < items.length) {
                // 하이라이트된 캠페인으로 바로 이동. 아니면 form submit이 goSearch 수행.
                e.preventDefault();
                goCampaign(items[activeIndex].id);
              }
            }}
            role="combobox"
            aria-expanded
            aria-controls="gnb-search-listbox"
            aria-autocomplete="list"
            aria-activedescendant={activeIndex >= 0 ? `gnb-search-opt-${activeIndex}` : undefined}
            placeholder={t('search.placeholder')}
            className="border-input bg-background focus-visible:ring-ring/50 h-9 w-56 rounded-full border pr-9 pl-9 text-sm outline-none focus-visible:ring-[3px]"
          />
          <button
            type="button"
            aria-label={t('search.close')}
            onClick={() => setOpen(false)}
            className="text-muted-foreground hover:text-foreground absolute top-1/2 right-3 -translate-y-1/2"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </form>

      <div className="bg-popover text-popover-foreground absolute right-0 z-50 mt-2 w-72 rounded-md border p-2 shadow-md">
        {trimmed === '' ? (
          // 입력 전: 추천 검색어(테마 라벨).
          <>
            <p className="text-muted-foreground px-2 py-1 text-xs font-medium">
              {t('search.suggestions')}
            </p>
            <div className="flex flex-wrap gap-1.5 p-1">
              {THEMES.map((theme) => {
                const label = t(`enums.theme.${theme}`);
                return (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => goSearch(label)}
                    className="bg-muted hover:bg-accent rounded-full px-3 py-1 text-xs transition-colors"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </>
        ) : items.length > 0 ? (
          // 입력 중: 라이브 자동완성(캠페인). 클릭 시 상세로 이동. 새 입력이
          // 아직 검색되기 전이면 이전 결과를 유지(깜빡임 방지).
          <ul id="gnb-search-listbox" role="listbox" className="max-h-72 overflow-y-auto">
            {items.map((s, idx) => (
              <li
                key={s.id}
                role="option"
                id={`gnb-search-opt-${idx}`}
                aria-selected={idx === activeIndex}
              >
                <button
                  type="button"
                  onClick={() => goCampaign(s.id)}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={cn(
                    'flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-2 text-left',
                    idx === activeIndex ? 'bg-accent' : 'hover:bg-accent',
                  )}
                >
                  <span className="line-clamp-1 text-sm">{s.title}</span>
                  <span className="text-muted-foreground line-clamp-1 text-xs">
                    {s.businessName}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          // 현재 입력이 검색 완료됐고 결과가 없을 때만 noResults. 아직 검색
          // 중(settled=false)이면 "검색 중"을 보여 성급한 noResults 깜빡임 방지.
          <p className="text-muted-foreground px-2 py-4 text-center text-sm">
            {settled ? t('search.noResults') : t('search.searching')}
          </p>
        )}
      </div>
    </div>
  );
}
