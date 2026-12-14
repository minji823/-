'use client';

import { FilePlus2, FileText, Settings2 } from 'lucide-react';
import { useState } from 'react';

import {
  InquiryReplyTemplateDialog,
  type TemplateDialogState,
} from '@/components/InquiryReplyTemplateDialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { type InquiryReplyTemplateView } from '@/lib/domain';

// 어드민 1:1 문의 답변 작성란 옆의 「템플릿」 메뉴. Gmail의 템플릿 메뉴처럼
// 삽입 · 현재 답변을 새 템플릿으로 저장 · 관리(추가/수정/삭제)를 한 곳에 둔다.
// 템플릿은 작성란에 복사될 뿐이라 불러온 뒤 자유롭게 고쳐 쓸 수 있다.
export function InquiryReplyTemplateMenu({
  initialTemplates,
  currentReply,
  disabled,
  onInsert,
}: {
  initialTemplates: InquiryReplyTemplateView[];
  // 「현재 답변을 새 템플릿으로 저장」의 원문.
  currentReply: string;
  disabled?: boolean;
  onInsert: (body: string) => void;
}) {
  // 저장·삭제 결과를 바로 반영하려고 로컬에 들고 있는다. 서버 목록은 다음
  // 진입 때 다시 읽힌다(액션이 문의 화면을 무효화한다).
  const [templates, setTemplates] = useState(initialTemplates);
  const [dialog, setDialog] = useState<TemplateDialogState>({ mode: 'closed' });

  return (
    <>
      {/* modal={false}: 메뉴 항목에서 창을 바로 열 때 메뉴의 포인터 잠금이 창에
          남아 클릭이 막히는 Radix 이슈를 피한다. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" disabled={disabled}>
            <FileText className="mr-1 h-4 w-4" />
            템플릿
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="text-muted-foreground text-xs">
            템플릿 삽입
          </DropdownMenuLabel>
          {templates.length === 0 ? (
            <DropdownMenuItem disabled>저장된 템플릿이 없습니다</DropdownMenuItem>
          ) : (
            <div className="max-h-72 overflow-y-auto">
              {templates.map((template) => (
                <DropdownMenuItem key={template.id} onSelect={() => onInsert(template.body)}>
                  <span className="truncate">{template.title}</span>
                </DropdownMenuItem>
              ))}
            </div>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={!currentReply.trim()}
            onSelect={() =>
              setDialog({
                mode: 'edit',
                draft: { title: '', body: currentReply.trim() },
                returnTo: 'closed',
              })
            }
          >
            <FilePlus2 />
            현재 답변을 새 템플릿으로 저장
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog({ mode: 'list' })}>
            <Settings2 />
            템플릿 관리
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <InquiryReplyTemplateDialog
        state={dialog}
        onStateChange={setDialog}
        templates={templates}
        onTemplatesChange={setTemplates}
      />
    </>
  );
}
