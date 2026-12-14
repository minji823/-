'use client';

import { AttachmentField } from '@/components/AttachmentField';
import {
  deleteReturnDocumentAction,
  uploadReturnDocumentAction,
} from '@/lib/actions/return-documents';
import {
  RETURN_DOCUMENT_HINT,
  RETURN_DOCUMENT_LABEL,
  RETURN_DOCUMENT_MAX_COUNT,
  RETURN_DOCUMENT_MAX_LABEL,
  RETURN_DOCUMENT_MIME_TYPES,
  validateReturnDocumentFile,
  withObjectParticle,
  type ReturnDocument,
  type ReturnDocumentType,
} from '@/lib/domain';

// 정산 서류 한 종류를 담당하는 필드. 종류마다 받을 수 있는 장수가 다르고
// (RETURN_DOCUMENT_MAX_COUNT) 라벨·안내 문구도 종류에서 파생되므로, 공용
// AttachmentField에 그 값들만 얹는 얇은 래퍼다.
export function ReturnDocumentField({
  docType,
  values,
  onChange,
  disabled = false,
  invalid = false,
  preservedPaths,
  preservedLabel,
  replaceable,
}: {
  docType: ReturnDocumentType;
  values: ReturnDocument[];
  onChange: (next: ReturnDocument[]) => void;
  preservedPaths?: ReadonlySet<string>;
  // AttachmentField로 그대로 넘긴다 — 의미는 그쪽 주석 참고.
  preservedLabel?: string | null;
  replaceable?: boolean;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const label = RETURN_DOCUMENT_LABEL[docType];

  return (
    <AttachmentField<ReturnDocument>
      id={`doc-${docType}`}
      label={label}
      hint={RETURN_DOCUMENT_HINT[docType]}
      max={RETURN_DOCUMENT_MAX_COUNT[docType]}
      values={values}
      onChange={onChange}
      upload={async (file) => {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('docType', docType);
        const result = await uploadReturnDocumentAction(fd);
        return result.ok ? { ok: true, file: result.document } : result;
      }}
      adapter={{
        validate: validateReturnDocumentFile,
        remove: deleteReturnDocumentAction,
        accept: RETURN_DOCUMENT_MIME_TYPES,
        constraintHint: `이미지 또는 PDF · ${RETURN_DOCUMENT_MAX_LABEL} 이하`,
      }}
      disabled={disabled}
      invalid={invalid}
      invalidMessage={`${withObjectParticle(label)} 첨부해주세요.`}
      preservedPaths={preservedPaths}
      preservedLabel={preservedLabel}
      replaceable={replaceable}
    />
  );
}
