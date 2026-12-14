'use client';

import { CalendarIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Button } from './button';
import { Calendar } from './calendar';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { cn } from './utils';

// 단일 날짜 선택기. 브라우저 기본 `<input type="date">` 대신 서비스 UI와 같은
// 달력을 쓴다 — 어드민 기간 필터와 같은 컴포넌트라 화면마다 날짜 UI가 달라지지
// 않는다.
//
// 값은 코드베이스 전역 규칙대로 `YYYY-MM-DD` 문자열로 주고받는다.

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

// Date → 'YYYY-MM-DD'. **toISOString()을 쓰면 안 된다** — react-day-picker가 주는
// Date는 로컬 자정이라, KST(UTC+9)에서는 UTC로 환산하면 전날이 되어 하루씩 밀린다.
export function toDateValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// 'YYYY-MM-DD' → 로컬 자정 Date. 위와 같은 이유로 `new Date('2026-08-31')`
// (= UTC 자정 파싱)을 쓰지 않는다.
export function fromDateValue(value: string | undefined | null): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function DatePicker({
  id,
  value,
  onChange,
  placeholder = '날짜 선택',
  disabled = false,
  // 선택 가능 범위(YYYY-MM-DD). 서버 검증과 같은 규칙을 달력에도 걸어 애초에
  // 못 고르게 한다.
  fromDate,
  toDate,
  // 범위 안이지만 개별로 막힌 날짜(YYYY-MM-DD). 캠페인의 이용 불가 날짜가 온다.
  // 트리거 버튼을 잠그는 `disabled`와 이름이 겹치지 않게 따로 둔다.
  disabledDates,
  className,
  'aria-invalid': ariaInvalid,
}: {
  id?: string;
  value: string | undefined;
  onChange: (next: string) => void;
  placeholder?: string;
  disabled?: boolean;
  fromDate?: string;
  toDate?: string;
  disabledDates?: string[];
  className?: string;
  'aria-invalid'?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = fromDateValue(value);
  const blocked = useMemo(
    () => (disabledDates ?? []).map(fromDateValue).filter((d): d is Date => !!d),
    [disabledDates],
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-invalid={ariaInvalid}
          className={cn(
            'w-full justify-start text-left font-normal',
            !selected && 'text-muted-foreground',
            className,
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
          {selected ? toDateValue(selected) : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          // 값이 비어 있으면 하한이 있는 달로 연다. 이번 달로 열면 이용 가능
          // 기간이 두 달 뒤인 캠페인은 "전부 회색인 달력"이 뜬다.
          defaultMonth={selected ?? fromDateValue(fromDate)}
          fromDate={fromDateValue(fromDate)}
          toDate={fromDateValue(toDate)}
          disabled={blocked.length > 0 ? blocked : undefined}
          onSelect={(next) => {
            if (!next) return;
            onChange(toDateValue(next));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
