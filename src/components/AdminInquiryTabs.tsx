'use client';

import { CheckCircle2, Clock, Trash2 } from 'lucide-react';

import { useListNavigation } from '@/components/AdminListControls';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/components/ui/utils';
import {
  DEFAULT_INQUIRY_TAB,
  INQUIRY_TAB_LABEL,
  INQUIRY_TABS,
  type AdminInquiryTabCounts,
  type InquiryTab,
} from '@/lib/queries/admin-inquiries';

// 상태 탭바. 목록을 거르는 필터라 표 카드(AdminInquiriesView) 헤더의 제목 자리에
// 놓인다(2026-11-06, 원래는 페이지 헤더에 있었다). 탭 전환이 URL만 바꾸고 서버가
// 다시 조회하므로 표와 상태를 공유하지 않는 별도 컴포넌트로 둔다.

// 탭 아이콘은 상태 뱃지(InquiryStatusBadge)와 같은 것을 쓴다 — 탭에서 고른
// 상태가 표 안에서 어떤 뱃지로 나타나는지 눈으로 이어진다.
const INQUIRY_TAB_ICON: Record<InquiryTab, typeof Clock> = {
  pending: Clock,
  answered: CheckCircle2,
  deleted: Trash2,
};

export function AdminInquiryTabs({
  tab,
  counts,
}: {
  tab: InquiryTab;
  counts: AdminInquiryTabCounts;
}) {
  const { setFilter } = useListNavigation();

  const changeTab = (value: string) => {
    const next = INQUIRY_TABS.find((t) => t === value) ?? DEFAULT_INQUIRY_TAB;
    setFilter((params) => {
      if (next === DEFAULT_INQUIRY_TAB) params.delete('tab');
      else params.set('tab', next);
      // 탭마다 기본 정렬이 다르다 — 이전 탭의 정렬을 물고 가면 답변 대기 탭이
      // 최신순으로 열려 "오래된 순으로 처리"라는 전제가 조용히 깨진다.
      params.delete('sort');
    });
  };

  return (
    <Tabs value={tab} onValueChange={changeTab} className="gap-0">
      <TabsList>
        {INQUIRY_TABS.map((value) => {
          const Icon = INQUIRY_TAB_ICON[value];
          return (
            <TabsTrigger key={value} value={value} className="gap-1.5 px-3">
              <Icon className="h-3.5 w-3.5" />
              {INQUIRY_TAB_LABEL[value]}
              <TabCount
                count={counts[value]}
                active={tab === value}
                // 답변 대기는 처리할 작업 큐다 — 남아 있으면 강조해서 다른 탭을
                // 보고 있어도 눈에 걸리게 한다.
                highlight={value === 'pending'}
              />
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}

// 탭 라벨 옆 건수 알약. tabular-nums + 최소폭이라 1건→10건처럼 자릿수가 늘어도
// 탭 너비가 움찔거리지 않는다.
function TabCount({
  count,
  active,
  highlight,
}: {
  count: number;
  active: boolean;
  highlight: boolean;
}) {
  return (
    <span
      className={cn(
        'inline-flex min-w-5 justify-center rounded-full px-1.5 py-px text-[11px] leading-4 font-semibold tabular-nums',
        active
          ? 'bg-primary text-primary-foreground'
          : highlight && count > 0
            ? 'bg-primary/10 text-primary'
            : 'bg-background text-muted-foreground',
      )}
    >
      {count}
    </span>
  );
}
