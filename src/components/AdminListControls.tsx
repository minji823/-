'use client';

import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';

import { Input } from '@/components/ui/input';
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TableHead } from '@/components/ui/table';
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  pageItems,
  parsePageSize,
  SEARCH_DEBOUNCE_MS,
  type PageSize,
} from '@/lib/admin-list-params';

// Shared chrome for the admin list screens. Both /admin/campaigns and
// /admin/applications filter and paginate on the server with the URL as the
// single source of truth, so they share the same navigation plumbing and the
// same controls — only the columns and the predicate differ.

// ---------------------------------------------------------------------------
// URL navigation
// ---------------------------------------------------------------------------

export interface ListNavigation {
  // True while a filter/page navigation is in flight. Dim the table body with
  // this — never the whole page, or every keystroke blanks the screen.
  pending: boolean;
  // Change filters. Always drops ?page= : narrowing the result set while on
  // page 3 would otherwise land on an empty page.
  setFilter: (mutate: (params: URLSearchParams) => void) => void;
  // Change pagination without touching the filters.
  setPage: (page: number) => void;
  hrefForPage: (page: number) => string;
}

export function useListNavigation(): ListNavigation {
  const router = useRouter();
  const pathname = usePathname();
  // useSearchParams (not window.location) so href building works identically
  // during SSR and after hydration — no mismatch on the pagination links.
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const buildHref = useCallback(
    (mutate: (params: URLSearchParams) => void): string => {
      const params = new URLSearchParams(searchParams.toString());
      mutate(params);
      const qs = params.toString();
      return qs ? `${pathname}?${qs}` : pathname;
    },
    [pathname, searchParams],
  );

  const navigate = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const href = buildHref(mutate);
      // replace, not push: filter clicks shouldn't each become a back-button step.
      startTransition(() => router.replace(href, { scroll: false }));
    },
    [buildHref, router],
  );

  const setFilter = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      navigate((params) => {
        mutate(params);
        params.delete('page');
      });
    },
    [navigate],
  );

  const setPage = useCallback(
    (page: number) => {
      navigate((params) => {
        if (page > 1) params.set('page', String(page));
        else params.delete('page');
      });
    },
    [navigate],
  );

  const hrefForPage = useCallback(
    (page: number) =>
      buildHref((params) => {
        if (page > 1) params.set('page', String(page));
        else params.delete('page');
      }),
    [buildHref],
  );

  return { pending, setFilter, setPage, hrefForPage };
}

// Helper for the enum filter rows: 'all' clears the param, anything else sets it.
export function setEnumParam(params: URLSearchParams, key: string, value: string): void {
  if (value === 'all') params.delete(key);
  else params.set(key, value);
}

// ---------------------------------------------------------------------------
// Browser-remembered preferences
// ---------------------------------------------------------------------------

// Some list settings are a per-person working habit rather than part of the
// query someone means to share — page size, and "이용 예정만 보기". Those live
// in the browser (device display settings, not account settings) and are then
// applied to the URL so the *server* query sees them. Each screen gets its own
// key so a second list can't overwrite the first.
interface PreferenceStore {
  // undefined = not read from localStorage yet.
  cached: unknown;
  listeners: Set<() => void>;
}

const preferenceStores = new Map<string, PreferenceStore>();

function storeFor(key: string): PreferenceStore {
  let store = preferenceStores.get(key);
  if (!store) {
    store = { cached: undefined, listeners: new Set() };
    preferenceStores.set(key, store);
  }
  return store;
}

// localStorage can throw on access alone (Safari private mode), so every touch
// is wrapped.
function readStored<T>(key: string, parse: (raw: string | null) => T | null): T | null {
  try {
    return parse(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

// Treated as an external store and read via useSyncExternalStore: reading
// localStorage in a useState initializer would mismatch the server render, and
// layering it on in an effect would cost an extra render on every visit.
function useStoredPreference<T>(
  storageKey: string,
  parse: (raw: string | null) => T | null,
  serialize: (value: T) => string,
): { stored: T | null; remember: (value: T) => void } {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const store = storeFor(storageKey);
      store.listeners.add(onStoreChange);
      return () => {
        store.listeners.delete(onStoreChange);
      };
    },
    [storageKey],
  );

  // parse/serialize are re-created on every render by the wrappers below, so
  // they're deliberately out of the dep arrays — the store is keyed by
  // storageKey and reads the value at most once per key.
  const parseRef = useRef(parse);
  const serializeRef = useRef(serialize);
  useEffect(() => {
    parseRef.current = parse;
    serializeRef.current = serialize;
  });

  const getSnapshot = useCallback(() => {
    const store = storeFor(storageKey);
    if (store.cached === undefined) store.cached = readStored(storageKey, parseRef.current);
    return store.cached as T | null;
  }, [storageKey]);

  // Server render / hydration — no localStorage, so treat it as unset.
  const getServerSnapshot = useCallback(() => null, []);

  const stored = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const remember = useCallback(
    (value: T) => {
      const store = storeFor(storageKey);
      store.cached = value;
      try {
        window.localStorage.setItem(storageKey, serializeRef.current(value));
      } catch {
        // Failing to persist doesn't break anything — the cache keeps it for
        // this session.
      }
      store.listeners.forEach((listener) => listener());
    },
    [storageKey],
  );

  return { stored, remember };
}

export function usePageSizePreference(storageKey: string): {
  stored: PageSize | null;
  remember: (size: PageSize) => void;
} {
  return useStoredPreference<PageSize>(storageKey, parsePageSize, String);
}

// On/off list settings (현재는 「이용 예정만 보기」). '0'도 저장한다 — 껐다는
// 사실과 아직 한 번도 안 건드렸다는 사실은 다르다.
export function useFlagPreference(storageKey: string): {
  stored: boolean | null;
  remember: (on: boolean) => void;
} {
  return useStoredPreference<boolean>(
    storageKey,
    (raw) => (raw === '1' ? true : raw === '0' ? false : null),
    (on) => (on ? '1' : '0'),
  );
}

// Applies a remembered value to the URL once, so the *server* query uses it
// too. Only fires when the URL says nothing about the param — a shared link
// always wins over the recipient's stored preference.
function useStoredParamSync(
  param: string,
  value: string | null,
  urlSet: boolean,
  setFilter: ListNavigation['setFilter'],
): void {
  useEffect(() => {
    if (urlSet || value === null) return;
    setFilter((params) => params.set(param, value));
  }, [param, value, urlSet, setFilter]);
}

export function useStoredPageSizeSync(
  stored: PageSize | null,
  setFilter: ListNavigation['setFilter'],
): void {
  const searchParams = useSearchParams();
  useStoredParamSync(
    'size',
    stored !== null && stored !== DEFAULT_PAGE_SIZE ? String(stored) : null,
    parsePageSize(searchParams.get('size')) !== null,
    setFilter,
  );
}

// 기본값이 꺼짐이므로 켜진 것만 URL에 실어 보낸다.
export function useStoredFlagSync(
  param: string,
  stored: boolean | null,
  setFilter: ListNavigation['setFilter'],
): void {
  const searchParams = useSearchParams();
  useStoredParamSync(param, stored ? '1' : null, searchParams.get(param) !== null, setFilter);
}

// 일괄 초기화 — 필터만 지우고 페이지당 표시 건수는 남긴다. size까지 지우면
// useStoredPageSizeSync가 곧바로 다시 붙여 내비게이션이 두 번 일어난다.
export function clearFilterParams(params: URLSearchParams): void {
  const size = params.get('size');
  [...params.keys()].forEach((key) => params.delete(key));
  if (size) params.set('size', size);
}

// 행 전체를 클릭 대상으로 쓰되, 행 안의 링크·버튼은 각자의 동작을 그대로
// 유지해야 한다. 자식마다 stopPropagation을 붙이면 새 컨트롤을 추가할 때마다
// 빠뜨리게 되므로, 클릭이 어디서 시작됐는지를 한 곳에서 판별한다.
const INTERACTIVE_SELECTOR =
  'a, button, input, select, textarea, [role="button"], [role="menuitem"]';

export function isInteractiveClick(e: React.MouseEvent): boolean {
  const target = e.target;
  return target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null;
}

// 목록 표 전용 폭. 헤더·통계·필터는 디자인 기준 폭(`container` = 1280px)에 두고,
// 표만 더 넓은 상한(`container-table` = 1600px)을 쓴다 — 폭 정의는 tailwind.css에
// 이유와 함께 모여 있다.
//
// 넉넉한 화면에서는 가로 스크롤 자체가 사라져 작업 버튼이 제자리에 그냥 놓이고,
// 좁은 화면에서는 여전히 스크롤 + sticky 작업 칼럼으로 떨어진다.
export function ListTableArea({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto container-table px-4">{children}</div>;
}

// 표 본문 영역의 최소 높이. 필터를 좁혀 행이 확 줄면 문서가 짧아지고, 표를 보려고
// 내려와 있던 스크롤을 브라우저가 새 문서 높이에 맞춰 강제로 끌어올린다 — 화면이
// 튀어 깜빡이는 것처럼 보인다. 결과가 0건이어도 자리를 유지해 그 점프를 없앤다.
// (표 컨테이너 자체가 아니라 표/빈 상태를 감싸는 바깥 상자에 건다. 안쪽은 가로
// 스크롤을 담당하므로 높이를 건드리면 sticky 칼럼 배치가 흔들린다.)
export const LIST_TABLE_MIN_HEIGHT = 'min-h-[60vh]';

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

// Label on a fixed-width left column, control on the right, so every filter row
// lines up at the same control start. Width is sized to the longest Korean
// label ("캠페인 타입").
export function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-3">
      <div className="text-muted-foreground w-24 shrink-0 text-xs">{label}</div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

// Debounced search box. `value` is the committed term (from the URL); the box
// keeps its own draft so typing never stutters on the round-trip.
export function SearchInput({
  value,
  onCommit,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onCommit: (next: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState(value);

  // Keep the callback in a ref so an unstable parent function doesn't restart
  // the debounce timer on every render — the search would never fire.
  const commitRef = useRef(onCommit);
  useEffect(() => {
    commitRef.current = onCommit;
  });

  // Follow the committed value when it changes from the outside (일괄 초기화,
  // back-navigation), but not on our own commits — those already match.
  const lastValue = useRef(value);
  useEffect(() => {
    if (lastValue.current === value) return;
    lastValue.current = value;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    const trimmed = draft.trim();
    if (trimmed === value) return;
    const id = setTimeout(() => {
      lastValue.current = trimmed;
      commitRef.current(trimmed);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [draft, value]);

  return (
    <div className="relative max-w-sm">
      <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
      {/* type=search keeps the search semantics (Esc to clear) but WebKit's
          built-in clear button is hidden — it overlapped the custom X below.
          The custom one stays because it skips the debounce and carries an
          aria-label. */}
      <Input
        type="search"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="h-8 pr-8 pl-8 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {draft && (
        <button
          type="button"
          onClick={() => {
            setDraft('');
            lastValue.current = '';
            commitRef.current('');
          }}
          aria-label="검색어 지우기"
          className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sortable column header
// ---------------------------------------------------------------------------

// 'none' = 이 칼럼 기준으로 정렬돼 있지 않음. 어떤 클릭이 어떤 상태로 가는지는
// 화면마다 다르므로(캠페인 목록은 3단 사이클, 지원내역은 칼럼별 2단 토글)
// 여기서는 표시와 클릭만 맡고 상태 전이는 호출자가 정한다.
export type SortIndicator = 'none' | 'asc' | 'desc';

export function SortIcon({ mode }: { mode: SortIndicator }) {
  if (mode === 'asc') return <ArrowUp className="h-4 w-4" />;
  if (mode === 'desc') return <ArrowDown className="h-4 w-4" />;
  // 정렬 기준이 아닌 칼럼은 흐리게 — 아이콘 3개가 같은 농도면 어느 칼럼이
  // 지금 정렬 기준인지 한눈에 안 잡힌다.
  return <ArrowUpDown className="h-4 w-4 opacity-40" />;
}

export function SortableHead({
  label,
  indicator,
  // "마감일 정렬: 마감일 빠른순. 클릭하여 변경" 같은 전체 문장.
  ariaLabel,
  onToggle,
  className,
}: {
  label: React.ReactNode;
  indicator: SortIndicator;
  ariaLabel: string;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={onToggle}
        className="text-foreground hover:bg-muted/50 -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-left text-sm font-medium transition-colors"
        aria-label={ariaLabel}
      >
        {label}
        {/* key로 mode 변경 시 컴포넌트 unmount→mount 되며 fade-in 적용 */}
        <span key={indicator} className="inline-flex shrink-0 animate-in duration-200 fade-in">
          <SortIcon mode={indicator} />
        </span>
      </button>
    </TableHead>
  );
}

export function PageSizeSelect({
  value,
  onChange,
}: {
  value: number;
  onChange: (size: PageSize) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className="text-muted-foreground text-sm whitespace-nowrap">페이지당</span>
      <Select
        value={String(value)}
        onValueChange={(v) => {
          const size = parsePageSize(v);
          if (size) onChange(size);
        }}
      >
        <SelectTrigger className="h-8 w-[88px]" aria-label="페이지당 표시 건수">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PAGE_SIZES.map((size) => (
            <SelectItem key={size} value={String(size)}>
              {size}건
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// Page links carry real hrefs so middle-click / open-in-new-tab work, but the
// click is intercepted and routed through router.replace so the move doesn't
// pile up history entries.
export function PageNav({
  current,
  total,
  hrefForPage,
  onNavigate,
}: {
  current: number;
  total: number;
  hrefForPage: (page: number) => string;
  onNavigate: (page: number) => void;
}) {
  const handle = (page: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    onNavigate(Math.min(Math.max(1, page), total));
  };

  return (
    <Pagination className="mt-4">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            href={hrefForPage(current - 1)}
            onClick={handle(current - 1)}
            aria-disabled={current === 1}
            className={current === 1 ? 'pointer-events-none opacity-50' : undefined}
          />
        </PaginationItem>
        {pageItems(current, total).map((item, i) =>
          item === 'ellipsis' ? (
            <PaginationItem key={`gap-${i}`}>
              <PaginationEllipsis />
            </PaginationItem>
          ) : (
            <PaginationItem key={item}>
              <PaginationLink
                href={hrefForPage(item)}
                onClick={handle(item)}
                isActive={item === current}
              >
                {item}
              </PaginationLink>
            </PaginationItem>
          ),
        )}
        <PaginationItem>
          <PaginationNext
            href={hrefForPage(current + 1)}
            onClick={handle(current + 1)}
            aria-disabled={current === total}
            className={current === total ? 'pointer-events-none opacity-50' : undefined}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

// Background surface for the sticky right-hand 작업 column. It sits inside the
// sticky cell (= the positioning context) and frosts the content scrolling
// underneath — a translucent card color plus a backdrop blur, so the column
// reads as floating glass rather than a hard opaque strip.
//
// The `supports-[backdrop-filter]` step is the same idiom as the AdminShell
// header: without blur support the tint has to be near-opaque or the text
// underneath stays legible through it; with blur it can be lighter.
//
// On row hover a muted tint is layered on top so the column matches the rest of
// the row. Shared by header and body; the header row has no group/row, so the
// tint never lights up there.
export function StickyColumnSurface() {
  return (
    <>
      <div
        aria-hidden
        className="bg-card/90 supports-[backdrop-filter]:bg-card/70 pointer-events-none absolute inset-0 backdrop-blur-sm"
      />
      <div
        aria-hidden
        className="bg-muted/50 pointer-events-none absolute inset-0 opacity-0 transition-opacity group-hover/row:opacity-100"
      />
    </>
  );
}

// Button cluster inside a body 작업 cell. Kept in flow (relative) so it defines
// the cell height and paints above the surface.
// 작업 칼럼 내용물. 버튼 수가 행마다 달라(상태 전환 + 일정 변경 요청 검토)
// 고정 폭을 넘길 수 있으므로 줄바꿈을 허용한다 — 넘치면 sticky 칼럼이 옆
// 칼럼을 덮어써 읽을 수 없게 된다.
export function ActionsBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex w-full flex-wrap items-center justify-end gap-1 px-3 py-2">
      {children}
    </div>
  );
}
