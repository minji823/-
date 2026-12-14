'use client';

import { ChevronDown, Download } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// 1:1 문의 목록 헤더의 「엑셀 다운로드」 메뉴. 범위를 고르면 Route Handler
// (/admin/inquiries/export)가 CSV를 내려준다. 지금 보고 있는 탭·페이지와 무관하게
// 고른 범위 전체가 한 파일이다 — 분석용으로 받는 자료라 화면 페이지 단위로
// 잘리면 쓸모가 없다. 순서는 목록 상태 탭과 같다.
const EXPORT_OPTIONS = [
  { scope: 'pending', label: '답변 대기' },
  { scope: 'answered', label: '답변 완료' },
  { scope: 'all', label: '전체 (답변 대기 + 답변 완료)' },
] as const;

export function AdminInquiryExportButton() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Download className="mr-1 h-4 w-4" />
          엑셀 다운로드
          <ChevronDown className="ml-1 h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          받을 범위 (삭제된 문의 제외)
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {EXPORT_OPTIONS.map((option) => (
          <DropdownMenuItem key={option.scope} asChild>
            {/* Plain anchor, not next/link: the response is a file download,
                not a page, so client-side navigation must not intercept it. */}
            <a href={`/admin/inquiries/export?scope=${option.scope}`} download>
              {option.label}
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
