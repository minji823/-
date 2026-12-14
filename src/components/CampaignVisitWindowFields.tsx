'use client';

import { useMemo, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker, fromDateValue, toDateValue } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { cn } from '@/components/ui/utils';
import {
  APPLICATION_LEAD_DAYS,
  applicationFloor,
  datesBetween,
  datesWithWeekdayInRange,
  firstApplicableDate,
  VISIT_BLOCKED_DATES_MAX,
  WEEKDAY_LABELS,
  weekdayOf,
} from '@/lib/domain';
import { kstToday } from '@/lib/kst';

// 이용 가능 기간 · 이용 불가 날짜.
//
// **상시모집 접힘 밖에 산다.** isAlwaysOpen은 "언제 신청할 수 있나"이고 여기는
// "언제 이용할 수 있나"다 — 상시모집이면서 9~10월만 이용 가능한 캠페인이 정상이다.
//
// 저장은 개별 날짜 목록 하나뿐이고(§domain visit-window), 요일 버튼과 Shift 구간은
// **입력 편의**일 뿐이다. 누르는 즉시 개별 날짜로 풀리므로 그 뒤에 하루만 다시
// 켜고 끄는 것도 자연스럽다.
export function CampaignVisitWindowFields({
  enabled,
  onEnabledChange,
  startAt,
  endAt,
  onPeriodChange,
  blockedDates,
  onBlockedDatesChange,
  disabled = false,
}: {
  enabled: boolean;
  onEnabledChange: (next: boolean) => void;
  startAt: string;
  endAt: string;
  onPeriodChange: (next: { startAt: string; endAt: string }) => void;
  blockedDates: string[];
  onBlockedDatesChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const hasPeriod = !!startAt && !!endAt && startAt <= endAt;

  // Shift+클릭 구간 토글의 기준점. 상태가 아니라 ref다 — 이 값이 바뀌어도 다시
  // 그릴 것이 없고, 렌더 중에 읽지도 않는다.
  const anchorRef = useRef<string | null>(null);

  const blockedSet = useMemo(() => new Set(blockedDates), [blockedDates]);
  const selectedDates = useMemo(
    () => blockedDates.map(fromDateValue).filter((d): d is Date => !!d),
    [blockedDates],
  );

  // 기간 안 날짜만 남기고 정렬해서 올린다 — 관리자가 기간을 좁히면 밖으로 밀려난
  // 날짜는 그 자리에서 사라진다(저장 때 에러로 되돌려 보내지 않는다).
  const commit = (next: Iterable<string>) => {
    const inRange = [...new Set(next)].filter((d) => d >= startAt && d <= endAt).sort();
    onBlockedDatesChange(inRange);
  };

  const toggleDates = (dates: string[]) => {
    // 하나라도 안 막혀 있으면 전부 막고, 전부 막혀 있으면 전부 푼다. "일부만
    // 선택된 요일을 눌렀더니 오히려 풀렸다"가 되지 않게 한다.
    const allBlocked = dates.every((d) => blockedSet.has(d));
    const next = new Set(blockedSet);
    for (const d of dates) {
      if (allBlocked) next.delete(d);
      else next.add(d);
    }
    commit(next);
  };

  const weekdayStats = useMemo(() => {
    if (!hasPeriod) return [];
    return WEEKDAY_LABELS.map((label, weekday) => {
      const all = datesWithWeekdayInRange(startAt, endAt, weekday);
      const blocked = all.filter((d) => blockedSet.has(d)).length;
      return { label, weekday, total: all.length, blocked };
    });
  }, [hasPeriod, startAt, endAt, blockedSet]);

  const overMax = blockedDates.length > VISIT_BLOCKED_DATES_MAX;

  // 신청 하한(오늘 + 4일) 이후로 남는 날이 없는 기간이면 공개 화면에서 바로 마감으로
  // 보인다(campaignClosureReason). 저장은 막지 않는다 — 지난 캠페인의 문구를 고치러
  // 들어왔을 때 기간 때문에 저장이 막히면 안 된다(validateVisitWindow와 같은 원칙).
  const today = kstToday();
  const noApplicableDate =
    enabled && hasPeriod && firstApplicableDate({ startAt, endAt, blockedDates }, today) === null;

  return (
    <div className="border-border space-y-3 rounded-md border p-4">
      <div className="flex items-center gap-2">
        <Checkbox
          id="hasVisitPeriod"
          checked={enabled}
          disabled={disabled}
          onCheckedChange={(v) => onEnabledChange(!!v)}
        />
        <Label htmlFor="hasVisitPeriod" className="cursor-pointer">
          이용 가능 기간 설정
        </Label>
      </div>
      <p className="text-muted-foreground text-xs">
        신청자가 <b>이용 희망일</b>(기자단은 컨텐츠 발행 가능일)로 고를 수 있는 구간입니다. 모집
        기간과는 별개라 상시모집 캠페인에도 걸 수 있습니다. 체크하지 않으면 오늘로부터{' '}
        {APPLICATION_LEAD_DAYS}일 뒤 날짜부터 아무 날짜나 신청됩니다. 기간을 설정해도 오늘 포함{' '}
        {APPLICATION_LEAD_DAYS - 1}일 이내 날짜는 신청할 수 없습니다.
      </p>

      {/* 상시모집·콘텐츠 등록기간과 같은 접기 방식 — 언마운트하지 않아 다시 켜면
          입력값이 그대로 돌아온다. */}
      <div
        aria-hidden={!enabled}
        className={cn(
          'grid transition-all',
          enabled ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="overflow-hidden">
          <div className="space-y-4 pt-1">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="visitPeriodStartAt">이용 시작일 *</Label>
                <DatePicker
                  id="visitPeriodStartAt"
                  value={startAt}
                  disabled={disabled || !enabled}
                  placeholder="이용 시작일 선택"
                  onChange={(v) => onPeriodChange({ startAt: v, endAt })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="visitPeriodEndAt">이용 종료일 *</Label>
                <DatePicker
                  id="visitPeriodEndAt"
                  value={endAt}
                  disabled={disabled || !enabled}
                  placeholder="이용 종료일 선택"
                  // 애초에 역전을 못 고르게 한다 — 서버도 같은 규칙을 재검증한다.
                  fromDate={startAt || undefined}
                  onChange={(v) => onPeriodChange({ startAt, endAt: v })}
                />
              </div>
            </div>

            {noApplicableDate && (
              <p className="text-destructive text-xs" role="alert">
                이 기간에는 신청 가능한 날짜가 없습니다. 신청은 오늘로부터 {APPLICATION_LEAD_DAYS}일
                뒤({applicationFloor(today)})부터 받으므로, 저장하면 공개 화면에 마감으로
                표시됩니다.
              </p>
            )}

            {!hasPeriod ? (
              <p className="text-muted-foreground text-xs">
                이용 불가 날짜는 기간을 먼저 정한 뒤 지정할 수 있습니다.
              </p>
            ) : (
              <div className="space-y-3 border-t pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>이용 불가 날짜</Label>
                  <span
                    className={cn(
                      'text-xs tabular-nums',
                      overMax ? 'text-destructive' : 'text-muted-foreground',
                    )}
                  >
                    총 {blockedDates.length}일 / 최대 {VISIT_BLOCKED_DATES_MAX}일
                  </span>
                </div>

                {/* 요일 일괄 — 정기 휴무를 한 번에 찍는다. 규칙으로 저장하지 않고
                    누르는 즉시 개별 날짜로 풀어서 넣는다. */}
                <div className="space-y-1">
                  <p className="text-muted-foreground text-xs">
                    요일 일괄 — 누르면 기간 내 해당 요일 전체를 토글합니다.
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {weekdayStats.map(({ label, weekday, total, blocked }) => (
                      <Button
                        key={weekday}
                        type="button"
                        size="sm"
                        variant={blocked > 0 && blocked === total ? 'default' : 'outline'}
                        disabled={disabled || total === 0}
                        aria-pressed={blocked > 0 && blocked === total}
                        className={cn(
                          'w-12',
                          // 일부만 막힌 요일 — 눌린 것도 안 눌린 것도 아니라는 표시.
                          blocked > 0 && blocked < total && 'border-primary text-primary',
                        )}
                        onClick={() =>
                          toggleDates(datesWithWeekdayInRange(startAt, endAt, weekday))
                        }
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* mode="default" — mode="multiple"은 onSelect가 선택을 자체 관리해
                    Shift 구간 토글을 가로챈다. 선택 표시만 맡기고 클릭의 의미는
                    여기서 정한다. */}
                <div className="border-border w-fit rounded-md border">
                  <Calendar
                    mode="default"
                    defaultMonth={fromDateValue(startAt)}
                    fromDate={fromDateValue(startAt)}
                    toDate={fromDateValue(endAt)}
                    numberOfMonths={2}
                    disabled={disabled}
                    // 내장 `selected` 모디파이어를 쓰지 않는 이유: calendar.tsx의
                    // classNames.day_selected(bg-primary)와 같은 요소에 함께 붙어
                    // 어느 배경이 이기는지가 CSS 출력 순서에 달리게 된다.
                    modifiers={{ blocked: selectedDates }}
                    modifiersClassNames={{
                      blocked:
                        'bg-destructive text-destructive-foreground hover:bg-destructive line-through',
                    }}
                    onDayClick={(day, modifiers, event) => {
                      if (disabled || modifiers.disabled) return;
                      const value = toDateValue(day);
                      const anchor = anchorRef.current;
                      if (event.shiftKey && anchor) {
                        toggleDates(datesBetween(anchor, value));
                      } else {
                        toggleDates([value]);
                      }
                      anchorRef.current = value;
                    }}
                  />
                </div>
                <p className="text-muted-foreground text-xs">
                  날짜를 클릭해 토글합니다. 시작점을 찍고 <b>Shift+클릭</b>하면 그 사이 구간을 한
                  번에 토글합니다 (연휴·휴장 기간).
                </p>

                {blockedDates.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1">
                      {blockedDates.map((d) => (
                        <button
                          key={d}
                          type="button"
                          disabled={disabled}
                          className="bg-muted hover:bg-muted/70 inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs tabular-nums disabled:opacity-50"
                          aria-label={`${d} 이용 불가 해제`}
                          onClick={() => commit(blockedDates.filter((x) => x !== d))}
                        >
                          {d.slice(5)} ({WEEKDAY_LABELS[weekdayOf(d)]}) ×
                        </button>
                      ))}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() => onBlockedDatesChange([])}
                    >
                      전체 해제
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
