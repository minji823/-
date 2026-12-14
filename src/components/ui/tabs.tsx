'use client';

import * as TabsPrimitive from '@radix-ui/react-tabs';
import * as React from 'react';

import { cn } from './utils';

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  );
}

function TabsList({
  className,
  wrap = false,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & {
  // 항목이 한 줄에 다 들어가지 않는 필터 바(어드민 상태 필터 등). 기본 한 줄 스타일을
  // 그대로 두고 줄바꿈만 켜면 **깨진다** — TabsTrigger가 한 줄 전제로 두 가지 제약을
  // 갖고 있기 때문이다:
  //
  //   flex-1               → 마지막 줄의 남는 공간을 그 줄 항목들이 나눠 가져,
  //                          항목 수가 적은 줄만 탭이 넓어진다(줄마다 너비가 다름)
  //   h-[calc(100%-1px)]   → 기준이 "한 줄 높이"가 아니라 여러 줄짜리 컨테이너 전체다
  //
  // 그래서 자식 제약을 부모에서 눌러 각 탭이 제 내용만큼만 차지하게 하고, 줄 간격을
  // 위해 gap을 준다. 컨테이너 모서리도 함께 낮춘다 — rounded-full은 한 줄(높이 36px)
  // 에서 알약이지만 두 줄에서는 커다란 타원이 된다.
  wrap?: boolean;
}) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        'bg-muted text-muted-foreground flex inline-flex h-9 w-fit items-center justify-center rounded-full p-[3px]',
        wrap &&
          'h-auto flex-wrap justify-start gap-1 rounded-xl [&>[data-slot=tabs-trigger]]:h-7 [&>[data-slot=tabs-trigger]]:flex-none',
        className,
      )}
      {...props}
    />
  );
}

// `wrap` TabsList 안에서 **줄을 여기서 끊는다**. 폭에 따라 갈리는 자리가 아니라
// 의미로 나뉜 자리(진행 중 / 종료)를 고정하기 위한 것 — 화면 폭이 바뀔 때마다
// 경계가 옮겨 다니면 눈이 매번 다시 훑어야 한다.
//
// flex-wrap 컨테이너에서 basis-full 항목은 자기 줄을 차지하고 뒤 항목을 다음 줄로
// 민다. 높이 0이라 보이지 않고, 포커스도 받지 않아 탭 순회에 끼지 않는다.
function TabsListBreak() {
  return <span aria-hidden className="basis-full" />;
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "data-[state=active]:bg-card dark:data-[state=active]:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:outline-ring dark:data-[state=active]:border-input dark:data-[state=active]:bg-input/30 text-foreground dark:text-muted-foreground inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-full border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-[3px] focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('flex-1 outline-none', className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsListBreak, TabsTrigger, TabsContent };
