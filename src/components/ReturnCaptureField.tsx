'use client';

import { AttachmentField } from '@/components/AttachmentField';
import {
  deleteReturnDocumentAction,
  uploadReturnCaptureAction,
} from '@/lib/actions/return-documents';
import {
  RETURN_CAPTURE_HINT,
  RETURN_CAPTURE_LABEL,
  RETURN_CAPTURE_MAX_COUNT,
  RETURN_DOCUMENT_MAX_LABEL,
  RETURN_DOCUMENT_MIME_TYPES,
  validateReturnDocumentFile,
  type ReturnCapture,
} from '@/lib/domain';

// 링크 한 건의 상단 노출 캡쳐. 링크 카드 안에 놓이므로 DOM id를 호출부가 준다 —
// 카드가 여러 개라 종류 이름만으로는 겹친다.
//
// 라벨에 *를 붙이지 않는다: 여러 글 중 일부만 상단에 오르는 것이 정상이라 링크마다
// 필수로 두면 보조 글까지 캡쳐를 강요하게 된다. 대신 제출 전체로 최소 1장을 서버가
// 확인한다(submitReturnContentAction).
export function ReturnCaptureField({
  id,
  values,
  onChange,
  disabled = false,
  preservedPaths,
  preservedLabel,
  replaceable,
}: {
  id: string;
  values: ReturnCapture[];
  onChange: (next: ReturnCapture[]) => void;
  preservedPaths?: ReadonlySet<string>;
  // AttachmentField로 그대로 넘긴다 — 의미는 그쪽 주석 참고.
  preservedLabel?: string | null;
  replaceable?: boolean;
  disabled?: boolean;
}) {
  return (
    <AttachmentField<ReturnCapture>
      id={id}
      label={RETURN_CAPTURE_LABEL}
      hint={RETURN_CAPTURE_HINT}
      max={RETURN_CAPTURE_MAX_COUNT}
      values={values}
      onChange={onChange}
      upload={async (file) => {
        const fd = new FormData();
        fd.append('file', file);
        const result = await uploadReturnCaptureAction(fd);
        return result.ok ? { ok: true, file: result.capture } : result;
      }}
      adapter={{
        validate: validateReturnDocumentFile,
        remove: deleteReturnDocumentAction,
        accept: RETURN_DOCUMENT_MIME_TYPES,
        constraintHint: `이미지 또는 PDF · ${RETURN_DOCUMENT_MAX_LABEL} 이하`,
      }}
      required={false}
      disabled={disabled}
      preservedPaths={preservedPaths}
      preservedLabel={preservedLabel}
      replaceable={replaceable}
    />
  );
}
