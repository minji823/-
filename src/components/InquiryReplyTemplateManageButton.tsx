'use client';

import { FileText } from 'lucide-react';
import { useState } from 'react';

import {
  InquiryReplyTemplateDialog,
  type TemplateDialogState,
} from '@/components/InquiryReplyTemplateDialog';
import { Button } from '@/components/ui/button';
import { type InquiryReplyTemplateView } from '@/lib/domain';

// 1:1 문의 목록 헤더의 「답변 템플릿 관리」 버튼. 상세의 답변 작성란 메뉴에서도 같은 창을
// 열 수 있지만, 그쪽은 문의를 하나 열어야만 닿는다 — 답변할 문의가 없을 때도 템플릿을
// 미리 만들고 고칠 수 있게 목록에도 입구를 둔다.
export function InquiryReplyTemplateManageButton({
  initialTemplates,
}: {
  initialTemplates: InquiryReplyTemplateView[];
}) {
  const [templates, setTemplates] = useState(initialTemplates);
  const [dialog, setDialog] = useState<TemplateDialogState>({ mode: 'closed' });

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setDialog({ mode: 'list' })}>
        <FileText className="mr-1 h-4 w-4" />
        답변 템플릿 관리
      </Button>
      <InquiryReplyTemplateDialog
        state={dialog}
        onStateChange={setDialog}
        templates={templates}
        onTemplatesChange={setTemplates}
      />
    </>
  );
}
