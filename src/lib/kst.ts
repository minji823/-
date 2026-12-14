// KST(UTC+9) wall-clock helpers, shared by client forms and server actions.
//
// Never derive "오늘"/"지금" from the browser's timezone: a user applying from
// Vietnam (UTC+7) would otherwise see a different day than the server enforces,
// and the form would accept dates the action rejects. Both sides read these.
//
// Implementation note — shifting the instant by +9h makes toISOString() print
// the KST wall clock, so slicing gives the KST date/time without a tz library.
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** Today in KST as `YYYY-MM-DD`. */
export function kstToday(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Current KST time as `HH:MM`. Comparable against the form's "HH:MM" values. */
export function kstNowTime(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(11, 16);
}

/** An instant as KST `YYYY-MM-DD HH:MM` — the wall clock operators read in exports. */
export function formatKstDateTime(date: Date): string {
  const iso = new Date(date.getTime() + KST_OFFSET_MS).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

// 어떤 날(YYYY-MM-DD)까지 남은 일수. 정렬만으로는 "얼마나 급한지"가 안 보여서,
// 날짜 옆에 D-N을 붙인다. 기준일(today)은 **반드시 kstToday()로 만들어 넘긴다** —
// 클라이언트에서 new Date()로 잡으면 자정 경계에서 SSR 결과와 어긋난다.
//
// 어드민 목록(이용일·리턴 마감 뱃지)과 서버(헤더 알림·Lark 본문)가 같이 쓴다.
// 같은 건의 D-day가 화면과 알림에서 다르게 보이면 안 되므로 함수가 하나여야 한다.
export function daysUntil(date: string, today: string): number {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const from = Date.parse(`${today}T00:00:00Z`);
  const to = Date.parse(`${date}T00:00:00Z`);
  return Math.round((to - from) / MS_PER_DAY);
}

/**
 * 남은 일수를 라벨로. `D-3` / `D-day` / `D+2`.
 *
 * **지난 날짜를 반드시 거쳐야 한다** — `D-${days}`로 직접 찍으면 음수에서 `D--2`가
 * 된다. 헤더 🔔의 취소 알림처럼 **떠 있는 동안 날짜가 지나갈 수 있는 자리**가 있어
 * 실제로 만나는 경우다(확인완료 전까지 줄이 남는다).
 */
export function ddayLabel(days: number): string {
  if (days === 0) return 'D-day';
  return days > 0 ? `D-${days}` : `D+${-days}`;
}
