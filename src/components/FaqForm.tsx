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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { createFaqAction, updateFaqAction } from '@/lib/actions/faqs';
import { FAQ_GUIDE_ETC_LABEL, type FaqCategory } from '@/lib/domain';
import { LOCALE_LABELS, LOCALES, type Locale, type LocalizedText } from '@/lib/i18n/config';
import type { FaqEdit } from '@/lib/queries/faqs';

// Radix Select can't hold an empty-string value, so "no category" gets a sentinel.
const NO_CATEGORY = '__none__';

const CampaignBodyEditor = dynamic(
  () => import('@/components/CampaignBodyEditor').then((m) => m.CampaignBodyEditor),
  {
    ssr: false,
    loading: () => <div className="bg-background min-h-[300px] animate-pulse rounded-md border" />,
  },
);

type BodyMap = Record<Locale, CampaignBodyDoc>;

// ko 탭에만 붙는 필수 표시.
const req = (l: Locale) => (l === 'ko' ? ' *' : '');

export function FaqForm({
  initial,
  categories,
  cancelHref = '/admin/faqs',
  successHref = '/admin/faqs',
}: {
  initial?: FaqEdit;
  categories: FaqCategory[];
  cancelHref?: string;
  successHref?: string;
}) {
  const router = useRouter();
  const isEdit = !!initial;
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [question, setQuestion] = useState<LocalizedText>({
    ko: initial?.questionKo ?? '',
    en: initial?.questionEn ?? '',
    vi: initial?.questionVi ?? '',
  });
  const [answer, setAnswer] = useState<BodyMap>({
    ko: (initial?.answerKo as CampaignBodyDoc | undefined) ?? [],
    en: (initial?.answerEn as CampaignBodyDoc | undefined) ?? [],
    vi: (initial?.answerVi as CampaignBodyDoc | undefined) ?? [],
  });
  const [isPublished, setIsPublished] = useState(initial?.isPublished ?? true);
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? NO_CATEGORY);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    startTransition(async () => {
      const payload = {
        question,
        answer,
        isPublished,
        categoryId: categoryId === NO_CATEGORY ? null : categoryId,
      };
      const result = isEdit
        ? await updateFaqAction(initial!.id, payload)
        : await createFaqAction(payload);
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      toast.success(isEdit ? 'FAQ가 수정되었습니다.' : 'FAQ가 등록되었습니다.');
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
              <Label htmlFor={`question-${l}`}>질문{req(l)}</Label>
              <Input
                id={`question-${l}`}
                value={question[l]}
                onChange={(e) => setQuestion((q) => ({ ...q, [l]: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>답변{req(l)}</Label>
              <CampaignBodyEditor
                key={l}
                initialContent={answer[l]}
                onChange={(doc) => setAnswer((a) => ({ ...a, [l]: doc }))}
              />
            </div>
          </TabsContent>
        ))}
      </Tabs>

      <div className="space-y-2">
        <Label htmlFor="categoryId">대분류</Label>
        <Select value={categoryId} onValueChange={setCategoryId}>
          <SelectTrigger id="categoryId" className="w-full sm:w-72">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
            <SelectItem value={NO_CATEGORY}>{FAQ_GUIDE_ETC_LABEL} (대분류 없음)</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-muted-foreground text-xs">
          메인페이지 「캠페인 허브 이용 안내」에서 이 대분류 아래에 나옵니다. 대분류 목록은 FAQ 관리
          화면에서 고칠 수 있습니다.
        </p>
      </div>

      <div className="space-y-2">
        <Label>게시 여부</Label>
        <label className="flex h-9 cursor-pointer items-center gap-2">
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
