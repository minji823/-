'use client';

import type { ReactNode } from 'react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

// 지난 기록을 담는 섹션(변경 이력·블랙리스트 이력·제출 이력)의 공통 껍데기.
// **기본은 접힘** — 지금 해야 할 일(제출 폼·검수 버튼·처리 버튼)이 먼저 눈에
// 들어와야 하고, 기록이 많은 건은 목록이 길어져 아래 내용을 밀어낸다.
//
// 같은 마크업이 화면마다 복사돼 있었다(마이페이지 변경 이력, 제출 이력, 어드민
// 상세 2곳). 트리거의 클래스 조합에 이유가 있어서 — 아래 주석 — 한 곳에 모은다.
export function CollapsibleSection({
  // 한 화면에 여러 개가 열릴 수 있으므로 Accordion 값은 호출부가 정한다.
  value,
  title,
  // 있으면 제목 옆에 "N건"으로 붙는다. 접힌 상태에서 안에 뭐가 얼마나 있는지 알려준다.
  count,
  // 그 기록이 곧 그 화면의 용건일 때만 펼친 채로 시작한다(어드민 상세의 「일정·이력」
  // 탭 — 그 탭을 여는 이유가 이력을 보는 것이다). 기본은 접힘 — 위 주석 참고.
  defaultOpen = false,
  children,
}: {
  value: string;
  title: string;
  count?: number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Accordion type="single" collapsible defaultValue={defaultOpen ? value : undefined}>
      <AccordionItem value={value} className="border-b-0">
        {/* 기본 트리거는 여러 줄 제목을 전제로 chevron을 반 칸 내려두는데
            (translate-y-0.5) 한 줄짜리 제목에서는 어긋나 보이므로 되돌린다.
            w-fit: 트리거 전체가 가로로 늘어나면 제목에서 멀리 떨어진 빈 공간도
            클릭 영역이 돼 어디를 눌러야 할지 알기 어렵다. */}
        <AccordionTrigger className="w-fit flex-none items-center gap-1.5 py-0 text-sm font-semibold [&>svg]:translate-y-0">
          {title}
          {count !== undefined && (
            <span className="text-muted-foreground font-normal">{count}건</span>
          )}
        </AccordionTrigger>
        <AccordionContent className="pt-3 pb-0">{children}</AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
