'use client';

import { GripVertical, ImageOff, Plus, Search, Trash2, X } from 'lucide-react';
import { Reorder, useDragControls } from 'motion/react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/components/ui/utils';
import {
  addCampaignToCarouselAction,
  createHomeCarouselAction,
  deleteHomeCarouselAction,
  removeCampaignFromCarouselAction,
  reorderCarouselCampaignsAction,
  reorderHomeCarouselsAction,
  searchCampaignsForCarouselAction,
  setHomeCarouselActiveAction,
  updateHomeCarouselTitleAction,
} from '@/lib/actions/home-carousels';
import {
  CAMPAIGN_TYPE_LABEL,
  CITY_LABEL,
  THEME_LABEL,
  type Campaign,
  type City,
} from '@/lib/domain';
import { LOCALE_LABELS, LOCALES, type LocalizedText } from '@/lib/i18n/config';
import type { HomeCarouselAdmin } from '@/lib/queries/home-carousels';

// 메인(홈)과 각 도시 목록 페이지의 캐러셀을 **같은 화면으로** 관리한다 — 편집 대상이
// 완전히 같아서(제목·순서·활성·핀 목록) 화면을 쪼개면 두 벌이 서서히 갈라진다.
// city를 생략하면 메인이다.
export function AdminHomeCarouselsView({
  carousels,
  city,
}: {
  carousels: HomeCarouselAdmin[];
  city?: City;
}) {
  const scope = city ? `${CITY_LABEL[city]} 캐러셀` : '메인 캐러셀';
  return (
    <div className="container mx-auto space-y-8 px-4 py-8">
      <div>
        <h2 className="mb-2">{scope} 관리</h2>
        <p className="text-muted-foreground text-sm">
          {city
            ? `${CITY_LABEL[city]} 목록 페이지 상단(도시 아이콘 아래)에 노출되는 캠페인 캐러셀.`
            : '홈 화면에 노출되는 캠페인 캐러셀.'}{' '}
          드래그로 순서를 바꾸고, 각 캐러셀에 표시할 캠페인을 직접 추가합니다. 활성화된 캐러셀 중
          캠페인이 1개 이상인 것만 사용자에게 보입니다.
        </p>
      </div>

      <CreateCarouselCard city={city} />

      <CarouselList carousels={carousels} />
    </div>
  );
}

function CreateCarouselCard({ city }: { city?: City }) {
  const [pending, startTransition] = useTransition();

  const onCreate = () => {
    startTransition(async () => {
      // 범위를 넘겨야 지금 보고 있는 목록에 추가된다 — 안 넘기면 메인에 붙는다.
      const result = await createHomeCarouselAction(city);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('캐러셀이 추가되었습니다.');
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>새 캐러셀 추가</CardTitle>
        <CardDescription>
          임시 제목·숨김 상태로 생성됩니다. 제목을 수정하고, 캠페인을 채운 뒤 노출 상태로
          전환하세요.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button type="button" onClick={onCreate} disabled={pending}>
          <Plus className="mr-1 h-4 w-4" />
          캐러셀 추가
        </Button>
      </CardContent>
    </Card>
  );
}

function CarouselList({ carousels }: { carousels: HomeCarouselAdmin[] }) {
  const [items, setItems] = useState(carousels);
  const [, startTransition] = useTransition();

  // Re-sync when the server returns a new list (after any mutation revalidates).
  useEffect(() => setItems(carousels), [carousels]);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const commitOrder = () => {
    startTransition(async () => {
      const result = await reorderHomeCarouselsAction(itemsRef.current.map((c) => c.id));
      if (!result.ok) toast.error(result.error);
    });
  };

  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="text-muted-foreground py-12 text-center">
          등록된 캐러셀이 없습니다. 위에서 첫 캐러셀을 추가하세요.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <h3>캐러셀 목록 ({items.length})</h3>
      <Reorder.Group axis="y" values={items} onReorder={setItems} className="space-y-4">
        {items.map((carousel) => (
          <CarouselReorderItem key={carousel.id} carousel={carousel} onCommitOrder={commitOrder} />
        ))}
      </Reorder.Group>
    </div>
  );
}

function CarouselReorderItem({
  carousel,
  onCommitOrder,
}: {
  carousel: HomeCarouselAdmin;
  onCommitOrder: () => void;
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={carousel}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onCommitOrder}
      // 캠페인을 추가·삭제하면 카드 높이가 바뀌는데, framer의 layout 애니메이션이
      // 기본 스프링이라 박스가 튕긴다(캠페인 하나 넣을 때마다 "띠용").
      // **layout={false}로 끄면 안 된다** — Reorder.Item은 onLayoutMeasure로 각 항목의
      // 박스를 재서 순서를 판정하므로, 끄면 드래그 정렬이 동작하지 않는다.
      // 그래서 layout은 켠 채 그 트랜지션만 0으로 눕힌다.
      transition={{ layout: { duration: 0 } }}
    >
      <CarouselCard
        carousel={carousel}
        dragHandle={
          <button
            type="button"
            aria-label="캐러셀 순서 이동"
            onPointerDown={(e) => controls.start(e)}
            className="text-muted-foreground hover:text-foreground cursor-grab touch-none active:cursor-grabbing"
          >
            <GripVertical className="h-5 w-5" />
          </button>
        }
      />
    </Reorder.Item>
  );
}

function CarouselCard({
  carousel,
  dragHandle,
}: {
  carousel: HomeCarouselAdmin;
  dragHandle: React.ReactNode;
}) {
  const [pending, startTransition] = useTransition();

  const onToggleActive = (checked: boolean) => {
    startTransition(async () => {
      const result = await setHomeCarouselActiveAction(carousel.id, checked);
      if (!result.ok) toast.error(result.error);
    });
  };

  const onDelete = () => {
    startTransition(async () => {
      const result = await deleteHomeCarouselAction(carousel.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('캐러셀이 삭제되었습니다.');
    });
  };

  return (
    <Card className={cn(!carousel.isActive && 'opacity-60')}>
      <CardContent className="space-y-4 p-4">
        <div className="flex items-center gap-3">
          {dragHandle}
          <TitleEditor carousel={carousel} />
          <div className="flex shrink-0 items-center gap-2">
            <Switch
              id={`active-${carousel.id}`}
              checked={carousel.isActive}
              onCheckedChange={onToggleActive}
              disabled={pending}
            />
            <Label htmlFor={`active-${carousel.id}`} className="cursor-pointer text-xs">
              {carousel.isActive ? '노출' : '숨김'}
            </Label>
            <DeleteConfirm onConfirm={onDelete} disabled={pending} />
          </div>
        </div>

        <CampaignList carousel={carousel} />
      </CardContent>
    </Card>
  );
}

// 언어별 제목 편집기. 한국어 필수, 영어/베트남어는 비우면 홈에서 한국어로 노출.
// 어느 탭이든 blur/Enter 시 3개 언어를 한 번에 저장한다.
function TitleEditor({ carousel }: { carousel: HomeCarouselAdmin }) {
  const current = (): LocalizedText => ({
    ko: carousel.titleKo,
    en: carousel.titleEn,
    vi: carousel.titleVi,
  });
  const [value, setValue] = useState<LocalizedText>(current);
  const [, startTransition] = useTransition();

  useEffect(() => {
    setValue({ ko: carousel.titleKo, en: carousel.titleEn, vi: carousel.titleVi });
  }, [carousel.titleKo, carousel.titleEn, carousel.titleVi]);

  const commit = () => {
    const unchanged =
      value.ko === carousel.titleKo &&
      value.en === carousel.titleEn &&
      value.vi === carousel.titleVi;
    if (unchanged) return;
    if (!value.ko.trim()) {
      setValue(current());
      return;
    }
    startTransition(async () => {
      const result = await updateHomeCarouselTitleAction(carousel.id, value);
      if (!result.ok) {
        toast.error(result.error);
        setValue(current());
      }
    });
  };

  return (
    <div className="min-w-0 flex-1">
      <Tabs defaultValue="ko">
        <TabsList className="h-7">
          {LOCALES.map((l) => (
            <TabsTrigger key={l} value={l} className="text-xs">
              {LOCALE_LABELS[l]}
              {l === 'ko' ? ' *' : ''}
            </TabsTrigger>
          ))}
        </TabsList>
        {LOCALES.map((l) => (
          <TabsContent key={l} value={l} className="mt-2">
            <Input
              value={value[l]}
              onChange={(e) => setValue((v) => ({ ...v, [l]: e.target.value }))}
              onBlur={commit}
              onKeyDown={(e) => {
                // 한글 IME 조합 중 Enter는 글자 확정용이라 무시한다.
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
              }}
              maxLength={60}
              className="font-medium"
              aria-label={`캐러셀 제목 (${LOCALE_LABELS[l]})`}
            />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

function CampaignList({ carousel }: { carousel: HomeCarouselAdmin }) {
  const [campaigns, setCampaigns] = useState(carousel.campaigns);
  const [, startTransition] = useTransition();

  useEffect(() => setCampaigns(carousel.campaigns), [carousel.campaigns]);

  const ref = useRef(campaigns);
  ref.current = campaigns;

  const commitOrder = () => {
    startTransition(async () => {
      const result = await reorderCarouselCampaignsAction(
        carousel.id,
        ref.current.map((c) => c.id),
      );
      if (!result.ok) toast.error(result.error);
    });
  };

  const onRemove = (campaignId: string) => {
    startTransition(async () => {
      const result = await removeCampaignFromCarouselAction(carousel.id, campaignId);
      if (!result.ok) toast.error(result.error);
    });
  };

  return (
    <div className="border-border space-y-2 rounded-md border border-dashed p-3">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground text-xs">캠페인 {campaigns.length}개</span>
        <AddCampaignPopover
          carouselId={carousel.id}
          existingIds={campaigns.map((c) => c.id)}
          city={carousel.city}
        />
      </div>

      {campaigns.length === 0 ? (
        <p className="text-muted-foreground py-4 text-center text-xs">
          아직 추가된 캠페인이 없습니다.
        </p>
      ) : (
        <Reorder.Group axis="y" values={campaigns} onReorder={setCampaigns} className="space-y-2">
          {campaigns.map((campaign) => (
            <CampaignRow
              key={campaign.id}
              campaign={campaign}
              onCommitOrder={commitOrder}
              onRemove={() => onRemove(campaign.id)}
            />
          ))}
        </Reorder.Group>
      )}
    </div>
  );
}

function CampaignRow({
  campaign,
  onCommitOrder,
  onRemove,
}: {
  campaign: Campaign;
  onCommitOrder: () => void;
  onRemove: () => void;
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={campaign}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onCommitOrder}
      // 캐러셀 카드와 같은 이유 — 캠페인을 추가·삭제하면 이 행들이 밀리는데 기본
      // 스프링이 튕긴다. 위 CarouselReorderItem 주석 참고(layout 자체는 끌 수 없다).
      transition={{ layout: { duration: 0 } }}
    >
      <div className="bg-card flex items-center gap-3 rounded-md border p-2">
        <button
          type="button"
          aria-label="캠페인 순서 이동"
          onPointerDown={(e) => controls.start(e)}
          className="text-muted-foreground hover:text-foreground cursor-grab touch-none active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <CampaignThumb url={campaign.thumbnailUrl} alt={campaign.title} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{campaign.title}</div>
          <div className="mt-0.5 flex flex-wrap gap-1">
            <Badge variant="secondary" className="text-[10px]">
              {CAMPAIGN_TYPE_LABEL[campaign.campaignType]}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {CITY_LABEL[campaign.city]}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              {THEME_LABEL[campaign.theme]}
            </Badge>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label="캠페인 제거"
          className="shrink-0"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </Reorder.Item>
  );
}

function AddCampaignPopover({
  carouselId,
  existingIds,
  city,
}: {
  carouselId: string;
  existingIds: string[];
  // 도시 캐러셀이면 그 도시 캠페인만 검색된다. 메인이면 undefined(전 도시).
  city?: City;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(false);
  const [, startTransition] = useTransition();

  // Debounced server search. Re-runs whenever the query or the open state
  // changes; existingIds are excluded so already-pinned campaigns don't show.
  const existingKey = existingIds.join(',');
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const rows = await searchCampaignsForCarouselAction(
        query,
        existingKey ? existingKey.split(',') : [],
        city,
      );
      if (!cancelled) {
        setResults(rows);
        setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, existingKey, city]);

  const onAdd = (campaignId: string) => {
    startTransition(async () => {
      const result = await addCampaignToCarouselAction(carouselId, campaignId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setQuery('');
      setOpen(false);
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Plus className="mr-1 h-4 w-4" />
          캠페인 추가
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="캠페인 제목·업체명 검색…"
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {loading ? (
              <div className="text-muted-foreground flex items-center justify-center gap-2 py-6 text-sm">
                <Search className="h-4 w-4 animate-pulse" />
                검색 중…
              </div>
            ) : (
              <>
                <CommandEmpty>일치하는 활성 캠페인이 없습니다.</CommandEmpty>
                <CommandGroup>
                  {results.map((campaign) => (
                    <CommandItem
                      key={campaign.id}
                      value={campaign.id}
                      onSelect={() => onAdd(campaign.id)}
                      className="flex items-center gap-2"
                    >
                      <CampaignThumb url={campaign.thumbnailUrl} alt={campaign.title} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm">{campaign.title}</div>
                        <div className="text-muted-foreground truncate text-xs">
                          {campaign.businessName}
                        </div>
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function CampaignThumb({ url, alt }: { url?: string; alt: string }) {
  const [errored, setErrored] = useState(false);
  if (!url || errored) {
    return (
      <div className="bg-muted text-muted-foreground flex h-10 w-14 shrink-0 items-center justify-center rounded">
        <ImageOff className="h-4 w-4" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      onError={() => setErrored(true)}
      className="h-10 w-14 shrink-0 rounded object-cover"
    />
  );
}

function DeleteConfirm({ onConfirm, disabled }: { onConfirm: () => void; disabled: boolean }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" disabled={disabled} aria-label="캐러셀 삭제">
          <Trash2 className="text-destructive h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>캐러셀을 삭제하시겠습니까?</AlertDialogTitle>
          <AlertDialogDescription>
            캐러셀과 캠페인 연결이 삭제됩니다. 캠페인 자체는 삭제되지 않으며, 되돌릴 수 없습니다.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>취소</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>삭제</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
