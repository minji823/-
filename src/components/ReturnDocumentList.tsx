'use client';

import { AttachmentLinkList } from '@/components/AttachmentLinkList';
import { createReturnDocumentUrlAction } from '@/lib/actions/return-documents';
import { RETURN_DOCUMENT_LABEL, type ReturnDocument } from '@/lib/domain';

// 리턴 정산 서류 목록. 종류 라벨과 URL 발급 액션만 얹는 얇은 래퍼다.
export function ReturnDocumentList({
  applicationId,
  documents,
}: {
  applicationId: string;
  documents: ReturnDocument[];
}) {
  return (
    <AttachmentLinkList
      applicationId={applicationId}
      items={documents}
      labelOf={(d) => RETURN_DOCUMENT_LABEL[d.docType]}
      createUrl={createReturnDocumentUrlAction}
    />
  );
}
