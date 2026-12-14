'use client';

import { ExternalLink } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { adultHeadcountOptions, childHeadcountOptions } from '@/lib/domain';

// 성인·소아 인원 + 「추가인원 예약하러가기」 한 덩어리. 신청 폼과 마이페이지 수정 창이
// 같은 규칙을 써야 해서 공용으로 뺐다(VisitTimePicker와 같은 취지).
//
// 자유 입력(type="number")이 아니라 드롭다운인 이유: 무료로 제공되는 인원은 캠페인이
// 정한 기준인원까지고, 자유 입력은 초과를 타이핑한 **뒤에야** 에러로 돌려보낸다.
// 고를 수 없게 만드는 편이 "왜 안 되는지"를 설명할 필요 자체를 없앤다.
export function HeadcountPicker({
  idPrefix,
  limit,
  storeUrl,
  numAdults,
  numChildren,
  onChange,
  // 어드민의 신청 폼 미리보기. 상위 fieldset의 disabled는 Radix 셀렉트는 잠그지만
  // <a>는 잠그지 못한다 — 미리보기에서 자사몰이 열리면 놀라므로 버튼을 죽인다.
  preview = false,
}: {
  idPrefix: string;
  limit: number;
  storeUrl?: string;
  numAdults: number;
  numChildren: number;
  onChange: (next: { numAdults: number; numChildren: number }) => void;
  preview?: boolean;
}) {
  // 성인을 올려 합계가 상한을 넘으면 소아를 그 자리에서 내린다. 남겨 두면 화면엔
  // 맞는 값이 떠 있는데 저장에서 거절당한다(캠페인 폼이 이용 가능 기간을 좁힐 때
  // 밖으로 밀려난 불가일을 버리는 것과 같은 규약).
  const changeAdults = (next: number) =>
    onChange({ numAdults: next, numChildren: Math.min(numChildren, Math.max(limit - next, 0)) });

  return (
    <div className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}numAdults`}>성인 인원 *</Label>
          <Select value={String(numAdults)} onValueChange={(v) => changeAdults(Number(v))}>
            <SelectTrigger id={`${idPrefix}numAdults`} className="w-full">
              <SelectValue placeholder="성인 인원" />
            </SelectTrigger>
            <SelectContent>
              {adultHeadcountOptions(limit).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}명
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}numChildren`}>소아 인원</Label>
          <Select
            value={String(numChildren)}
            onValueChange={(v) => onChange({ numAdults, numChildren: Number(v) })}
          >
            <SelectTrigger id={`${idPrefix}numChildren`} className="w-full">
              <SelectValue placeholder="소아 인원" />
            </SelectTrigger>
            <SelectContent>
              {childHeadcountOptions(limit, numAdults).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}명
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* 상한을 상시 알려 준다 — 소아 선택지가 왜 줄었는지가 여기서 읽힌다. */}
      <div className="flex items-center justify-between">
        <p className="text-muted-foreground text-xs">
          성인+소아 합계 최대 {limit}명까지 선택할 수 있습니다.
        </p>

        {storeUrl && (
          <Button
            asChild={!preview}
            type="button"
            variant="outline"
            size="sm"
            disabled={preview}
            className="w-full sm:w-auto"
          >
            {preview ? (
              <span>
                추가인원 예약하러가기
                <ExternalLink className="ml-1 h-3 w-3" />
              </span>
            ) : (
              <Link href={storeUrl} target="_blank" rel="noopener noreferrer">
                추가인원 예약하러가기
                <ExternalLink className="ml-1 h-3 w-3" />
              </Link>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
