'use client';

import { useState } from 'react';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

// 방문 시간 = 시 드롭다운(00~23) + 분 드롭다운(00/30). 자유 입력(type="time")은
// 임의 분을 타이핑할 수 있어 30분 단위를 강제하지 못하므로 분리한다. 값은
// "HH:MM" 문자열로 폼에 저장하며, 시·분이 모두 정해져야 완성된다(미완성=빈 값).
// 시를 고르면 분은 첫 유효 슬롯(보통 "00")으로 자동 채운다 — 정시 방문이 대부분이라
// 두 번째 선택이 대개 형식적이고, 30분이 필요하면 분만 바꾸면 된다.
// 신청 폼과 마이페이지 수정 창이 같은 규칙을 써야 해서 공용으로 뺐다.
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
const MINUTE_OPTIONS = ['00', '30'];
const LAST_MINUTE = MINUTE_OPTIONS[MINUTE_OPTIONS.length - 1];
const LAST_SLOT = `23:${LAST_MINUTE}`;

export function VisitTimePicker({
  id,
  value,
  onChange,
  minTime,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  // 선택 하한("HH:MM", 이 시각 이하는 못 고름). 이용 희망일이 오늘일 때만 넘어온다.
  minTime?: string;
}) {
  const matched = /^(\d{2}):(00|30)$/.exec(value ?? '');
  const [hour, setHour] = useState<string | null>(matched ? matched[1] : null);
  const [minute, setMinute] = useState<string | null>(matched ? matched[2] : null);

  const commit = (h: string | null, m: string | null) => {
    setHour(h);
    setMinute(m);
    onChange(h !== null && m !== null ? `${h}:${m}` : '');
  };

  const isSlotPast = (h: string, m: string) => minTime !== undefined && `${h}:${m}` <= minTime;
  // 그 시간대의 마지막 슬롯까지 지났으면 시 자체를 못 고르게 한다.
  const isHourPast = (h: string) => isSlotPast(h, LAST_MINUTE);
  const isMinutePast = (m: string) => hour !== null && isSlotPast(hour, m);

  // 시를 현재 시각과 같은 시로 옮기면 앞서 고른 분이 과거가 될 수 있다
  // (14:10 기준 15:00 → 14시 선택 = 14:00). 고른 분이 유효하면 그대로 두고,
  // 아직 안 골랐거나 과거가 됐으면 고를 수 있는 첫 슬롯으로 채운다. 시를 고를 수
  // 있다는 건 유효한 분이 하나는 남아 있다는 뜻이라 fallback은 null이 되지 않는다.
  const changeHour = (h: string) =>
    commit(
      h,
      minute !== null && !isSlotPast(h, minute)
        ? minute
        : (MINUTE_OPTIONS.find((m) => !isSlotPast(h, m)) ?? null),
    );

  // 날짜를 바꿔 이미 고른 시간이 과거가 되는 경우는 값을 지우지 않고 폼의 검증
  // 규칙이 잡는다 — 말없이 비우면 왜 사라졌는지 알 수 없다.

  // 오늘의 마지막 슬롯까지 지난 시각(KST 23:30 이후)이면 고를 수 있는 게 없다.
  // 셀렉트만 전부 비활성으로 두면 고장난 것처럼 보이므로 안내를 띄운다.
  if (minTime !== undefined && LAST_SLOT <= minTime) {
    return (
      <p className="text-destructive pt-2 text-sm">
        오늘은 선택 가능한 시간이 없습니다. 다른 날짜를 선택해주세요.
      </p>
    );
  }

  return (
    <div className="flex gap-2">
      <Select value={hour ?? undefined} onValueChange={changeHour}>
        <SelectTrigger id={id} className="flex-1">
          <SelectValue placeholder="시" />
        </SelectTrigger>
        <SelectContent>
          {HOUR_OPTIONS.map((h) => (
            <SelectItem key={h} value={h} disabled={isHourPast(h)}>
              {h}시
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={minute ?? undefined} onValueChange={(v) => commit(hour, v)}>
        <SelectTrigger className="flex-1">
          <SelectValue placeholder="분" />
        </SelectTrigger>
        <SelectContent>
          {MINUTE_OPTIONS.map((m) => (
            <SelectItem key={m} value={m} disabled={isMinutePast(m)}>
              {m}분
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
