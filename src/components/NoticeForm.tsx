'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import type { CampaignBodyDoc } from '@/components/CampaignBodyEditor';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { createNoticeAction, updateNoticeAction } from '@/lib/actions/notices';
import { LOCALE_LABELS, LOCALES, type Locale, type LocalizedText } from '@/lib/i18n/config';
import type { NoticeEdit } from '@/lib/queries/notices';

// BlockNote editor needs the same SSR-disabled dynamic import treatment as the
// campaign form — useCreateBlockNote touches window during render.
const CampaignBodyEditor = dynamic(
  () => import('@/components/CampaignBodyEditor').then((m) => m.CampaignBodyEditor),
  {
    ssr: false,
    loading: () => <div className="bg-background min-h-[300px] animate-pulse rounded-md border" />,
  },
);

type BodyMap = Record<Locale, CampaignBodyDoc>;

const req = (l: Locale) => (l === 'ko' ? ' *' : '');

export function NoticeForm({
  initial,
  cancelHref = '/admin/notices',
  successHref = '/admin/notices',
}: {
  initial?: NoticeEdit;
  cancelHref?: string;
  successHref?: string;
}) {
  const router = useRouter();
  const isEdit = !!initial;
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [title, setTitle] = useState<LocalizedText>({
    ko: initial?.titleKo ?? '',
    en: initial?.titleEn ?? '',
    vi: initial?.titleVi ?? '',
  });
  const [body, setBody] = useState<BodyMap>({
    ko: (initial?.bodyKo as CampaignBodyDoc | undefined) ?? [],
    en: (initial?.bodyEn as CampaignBodyDoc | undefined) ?? [],
    vi: (initial?.bodyVi as CampaignBodyDoc | undefined) ?? [],
  });
  const [pinned, setPinned] = useState(initial?.pinned ?? false);
  const [isPublished, setIsPublished] = useState(initial?.isPublished ?? true);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    startTransition(async () => {
      const payload = { title, body, pinned, isPublished };
      const result = isEdit
        ? await updateNoticeAction(initial!.id, payload)
        : await createNoticeAction(payload);
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      toast.success(isEdit ? '공지사항이 수정되었습니다.' : '공지사항이 등록되었습니다.');
      router.push(successHref);
      router.refresh();
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {/* 언어별 입력 — 한국어 필수, 영어/베트남어는 비우면 한국어로 노출됨 */}
      <Tabs defaultValue="ko">
        <TabsList>
          {LOCALES.map((l) => (
            <TabsTrigger key={l} value={l}>
              {LOCALE_LABELS[l]}
              {req(l)}
            </TabsTrigger>
          ))}
        </TabsList>
        {LOCALES.map((l) => (
          <TabsContent key={l} value={l} className="space-y-6 pt-4">
            <div className="space-y-2">
              <Label htmlFor={`title-${l}`}>제목{req(l)}</Label>
              <Input
                id={`title-${l}`}
                value={title[l]}
                onChange={(e) => setTitle((t) => ({ ...t, [l]: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>본문{req(l)}</Label>
              <CampaignBodyEditor
                key={l}
                initialContent={body[l]}
                onChange={(doc) => setBody((b) => ({ ...b, [l]: doc }))}
              />
            </div>
          </TabsContent>
        ))}
      </Tabs>

      <div className="flex gap-6">
        <label className="flex cursor-pointer items-center gap-2">
          <Checkbox checked={pinned} onCheckedChange={(v) => setPinned(v === true)} />
          <span className="text-sm">상단 고정</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <Checkbox checked={isPublished} onCheckedChange={(v) => setIsPublished(v === true)} />
          <span className="text-sm">게시</span>
        </label>
      </div>

      {serverError && <p className="text-destructive text-sm">{serverError}</p>}

      <div className="flex gap-3">
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          onClick={() => router.push(cancelHref)}
          disabled={pending}
        >
          취소
        </Button>
        <Button type="submit" className="flex-1" disabled={pending}>
          {pending ? '저장 중...' : isEdit ? '저장하기' : '등록하기'}
        </Button>
      </div>
    </form>
  );
}
