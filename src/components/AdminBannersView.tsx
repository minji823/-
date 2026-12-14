'use client';

import { ImageOff, Pencil, Trash2 } from 'lucide-react';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/components/ui/utils';
import {
  createBannerAction,
  deleteBannerAction,
  updateBannerAction,
  updateBannerDetailsAction,
} from '@/lib/actions/banners';
import type { Banner } from '@/lib/domain';

export function AdminBannersView({ banners }: { banners: Banner[] }) {
  return (
    <div className="container mx-auto space-y-8 px-4 py-8">
      <div>
        <h2 className="mb-2">메인 배너 관리</h2>
        <p className="text-muted-foreground text-sm">
          홈 화면 상단 캐러셀에 노출되는 배너. 활성화된 배너만 사용자에게 보입니다.
        </p>
      </div>

      <CreateBannerCard />

      <div className="space-y-3">
        <h3>배너 목록 ({banners.length})</h3>
        {banners.length === 0 ? (
          <Card>
            <CardContent className="text-muted-foreground py-12 text-center">
              등록된 배너가 없습니다.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4">
            {banners.map((b) => (
              <BannerRow key={b.id} banner={b} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CreateBannerCard() {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  // 파일 선택 여부로 제출 버튼을 잠근다. 네이티브 input이 숨겨져 있어 required를
  // 걸면 브라우저가 "focusable 하지 않은 컨트롤"이라며 제출 자체를 막는다.
  const [hasFile, setHasFile] = useState(false);
  // 성공 후 파일 필드를 초기 상태로 되돌리기 위한 remount 키.
  const [fieldKey, setFieldKey] = useState(0);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await createBannerAction(fd);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('배너가 추가되었습니다.');
      formRef.current?.reset();
      setHasFile(false);
      setFieldKey((k) => k + 1);
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>새 배너 추가</CardTitle>
        <CardDescription>JPG/PNG/WebP, 5MB 이하. 3:1 비율 권장.</CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="title">제목 (내부 식별용) *</Label>
            <Input id="title" name="title" required placeholder="예: 푸꾸옥 여름 프로모션" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="image">이미지 *</Label>
            <BannerImageField key={fieldKey} inputId="image" onSelect={setHasFile} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="linkUrl">링크 URL (선택)</Label>
              <Input
                id="linkUrl"
                name="linkUrl"
                placeholder="/campaigns/sponsorship 또는 https://..."
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sortOrder">표시 순서</Label>
              <Input id="sortOrder" name="sortOrder" type="number" defaultValue={0} />
            </div>
          </div>

          <Button type="submit" disabled={pending || !hasFile}>
            {pending ? '업로드 중…' : '배너 추가'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function BannerRow({ banner }: { banner: Banner }) {
  const [pending, startTransition] = useTransition();

  const onToggleActive = (checked: boolean) => {
    startTransition(async () => {
      const result = await updateBannerAction({ id: banner.id, isActive: checked });
      if (!result.ok) toast.error(result.error);
    });
  };

  const onSortChange = (value: number) => {
    startTransition(async () => {
      const result = await updateBannerAction({ id: banner.id, sortOrder: value });
      if (!result.ok) toast.error(result.error);
    });
  };

  const onDelete = () => {
    startTransition(async () => {
      const result = await deleteBannerAction(banner.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('배너가 삭제되었습니다.');
    });
  };

  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex gap-4">
          <BannerThumb url={banner.imageUrl} alt={banner.title} className="w-44 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-medium">{banner.title}</div>
                {banner.linkUrl && (
                  <a
                    href={banner.linkUrl}
                    className="text-muted-foreground hover:text-foreground block truncate text-xs"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {banner.linkUrl}
                  </a>
                )}
              </div>
              <div className="flex shrink-0 items-center">
                <EditBannerDialog banner={banner} disabled={pending} />
                <DeleteConfirm onConfirm={onDelete} disabled={pending} />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <Switch
                  id={`active-${banner.id}`}
                  checked={banner.isActive}
                  onCheckedChange={onToggleActive}
                  disabled={pending}
                />
                <Label htmlFor={`active-${banner.id}`} className="cursor-pointer">
                  {banner.isActive ? '활성' : '비활성'}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Label htmlFor={`sort-${banner.id}`} className="text-xs">
                  순서
                </Label>
                <SortOrderInput
                  id={`sort-${banner.id}`}
                  value={banner.sortOrder}
                  onCommit={onSortChange}
                  disabled={pending}
                />
              </div>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// 제목·링크·순서 수정 + 이미지 교체(선택). 이미지 칸을 비워두면 기존 이미지를
// 그대로 유지한다 — 텍스트만 고치려고 이미지를 다시 올릴 필요가 없게.
function EditBannerDialog({ banner, disabled }: { banner: Banner; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await updateBannerDetailsAction(fd);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('배너가 수정되었습니다.');
      setOpen(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" disabled={disabled} aria-label="배너 수정">
          <Pencil className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>배너 수정</DialogTitle>
          <DialogDescription>
            이미지를 새로 선택하지 않으면 기존 이미지가 유지됩니다.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <input type="hidden" name="id" value={banner.id} />

          <div className="space-y-2">
            <Label htmlFor={`edit-title-${banner.id}`}>제목 (내부 식별용) *</Label>
            <Input
              id={`edit-title-${banner.id}`}
              name="title"
              required
              defaultValue={banner.title}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor={`edit-link-${banner.id}`}>링크 URL (선택)</Label>
            <Input
              id={`edit-link-${banner.id}`}
              name="linkUrl"
              defaultValue={banner.linkUrl ?? ''}
              placeholder="/campaigns/sponsorship 또는 https://..."
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor={`edit-sort-${banner.id}`}>표시 순서</Label>
            <Input
              id={`edit-sort-${banner.id}`}
              name="sortOrder"
              type="number"
              defaultValue={banner.sortOrder}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor={`edit-image-${banner.id}`}>이미지 교체 (선택)</Label>
            <BannerImageField
              inputId={`edit-image-${banner.id}`}
              currentUrl={banner.imageUrl}
              currentAlt={banner.title}
            />
            <p className="text-muted-foreground text-xs">JPG/PNG/WebP, 5MB 이하. 3:1 비율 권장.</p>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? '저장 중…' : '저장'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// 파일 선택 UI. ui/input.tsx의 file: 스타일은 배경 없는 텍스트 버튼이라 폼 안에서
// 눌러야 할 곳으로 보이지 않는다 → CampaignForm·SortableImageField와 같은 방식으로
// 네이티브 input은 숨기고 outline 버튼 + 선택된 파일명을 보여준다.
// 파일을 고르면 objectURL로 즉시 미리보기를 갈아끼운다 — 저장 전에 무엇이 올라갈지
// 확인할 수 있어야 한다.
function BannerImageField({
  inputId,
  currentUrl,
  currentAlt,
  onSelect,
}: {
  inputId: string;
  currentUrl?: string;
  currentAlt?: string;
  onSelect?: (selected: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // 이전 objectURL은 값이 바뀌거나 언마운트될 때 해제한다(누수 방지).
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const shownUrl = previewUrl ?? currentUrl ?? null;

  return (
    <div className="space-y-2">
      {shownUrl ? (
        <BannerThumb key={shownUrl} url={shownUrl} alt={currentAlt ?? ''} className="w-full" />
      ) : (
        <div className="bg-muted text-muted-foreground flex aspect-[3/1] w-full items-center justify-center rounded-md border border-dashed text-xs">
          선택된 이미지 없음
        </div>
      )}
      <div className="flex items-center gap-3">
        {/* 숨겨도 폼 안에 남아 있으므로 FormData에는 그대로 실린다. */}
        <input
          ref={inputRef}
          id={inputId}
          name="image"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            setFileName(file?.name ?? null);
            setPreviewUrl(file ? URL.createObjectURL(file) : null);
            onSelect?.(Boolean(file));
          }}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
          {shownUrl ? '이미지 교체' : '이미지 선택'}
        </Button>
        <span className="text-muted-foreground min-w-0 truncate text-xs">
          {fileName ?? (currentUrl ? '기존 이미지 유지' : '선택된 파일 없음')}
        </span>
      </div>
    </div>
  );
}

// 미리보기 상자는 실제 배너와 같은 3:1. 업로드 이미지의 비율이 3:1이 아니어도
// 잘리지 않도록 object-contain — 관리자가 "무엇이 올라갔는지"를 먼저 봐야 한다.
// 남는 여백은 bg-muted로 채워 상자 크기가 항상 일정하게 보이게 한다.
function BannerThumb({ url, alt, className }: { url: string; alt: string; className?: string }) {
  const [errored, setErrored] = useState(false);
  if (errored) {
    return (
      <div
        className={cn(
          'bg-muted text-muted-foreground flex aspect-[3/1] items-center justify-center rounded-md border',
          className,
        )}
      >
        <ImageOff className="h-5 w-5" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={alt}
      onError={() => setErrored(true)}
      className={cn('bg-muted aspect-[3/1] rounded-md border object-contain', className)}
    />
  );
}

function SortOrderInput({
  id,
  value,
  onCommit,
  disabled,
}: {
  id: string;
  value: number;
  onCommit: (v: number) => void;
  disabled: boolean;
}) {
  const [local, setLocal] = useState(value);
  return (
    <Input
      id={id}
      type="number"
      value={local}
      onChange={(e) => setLocal(Number(e.target.value))}
      onBlur={() => {
        if (local !== value) onCommit(local);
      }}
      disabled={disabled}
      className="w-20"
    />
  );
}

function DeleteConfirm({ onConfirm, disabled }: { onConfirm: () => void; disabled: boolean }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon" disabled={disabled} aria-label="배너 삭제">
          <Trash2 className="text-destructive h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>배너를 삭제하시겠습니까?</AlertDialogTitle>
          <AlertDialogDescription>
            이미지 파일과 메타데이터가 함께 삭제됩니다. 되돌릴 수 없습니다.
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
