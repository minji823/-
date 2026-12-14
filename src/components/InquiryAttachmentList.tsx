'use client';

import { Paperclip } from 'lucide-react';
import { useTransition } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { createInquiryAttachmentUrlAction } from '@/lib/actions/inquiries';
import { formatFileSize, type InquiryAttachment } from '@/lib/domain';

// 제출된 문의의 첨부 목록(읽기 전용). 사용자 상세와 어드민 상세가 함께 쓴다.
//
// 첨부는 비공개 버킷에 있어 링크를 미리 박아둘 수 없다 — 누르는 시점에 서버가
// 작성자 본인·admin인지 확인하고 단기 서명 URL을 발급해 새 탭으로 연다.
//
// 실패 문구는 prop으로 받는다. 사용자 화면은 i18n을 타고 어드민은 한국어 고정이라
// 컴포넌트가 한쪽 방식을 고르면 다른 쪽이 어긋난다.
export function InquiryAttachmentList({
  inquiryId,
  attachments,
  openFailedMessage,
}: {
  inquiryId: string;
  attachments: InquiryAttachment[];
  openFailedMessage: string;
}) {
  const [pending, startTransition] = useTransition();

  if (attachments.length === 0) return null;

  const onOpen = (attachment: InquiryAttachment) => {
    startTransition(async () => {
      const result = await createInquiryAttachmentUrlAction(inquiryId, attachment.path);
      if (!result.ok) {
        toast.error(result.error || openFailedMessage);
        return;
      }
      // noopener — 서명 URL 탭이 이쪽 window를 참조하지 못하게 한다.
      window.open(result.url, '_blank', 'noopener,noreferrer');
    });
  };

  return (
    <ul className="space-y-1">
      {attachments.map((a) => (
        <li key={a.path}>
          <Button
            type="button"
            variant="outline"
            className="h-auto w-full justify-start gap-2 px-3 py-2 text-sm font-normal"
            onClick={() => onOpen(a)}
            disabled={pending}
          >
            <Paperclip className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">{a.name}</span>
            <span className="text-muted-foreground shrink-0 text-xs">{formatFileSize(a.size)}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
