'use client';

import { AttachmentField } from '@/components/AttachmentField';
import {
  createReturnMediaUploadUrlAction,
  deleteReturnMediaAction,
} from '@/lib/actions/return-media';
import {
  RETURN_MEDIA_IMAGE_HINT,
  RETURN_MEDIA_IMAGE_LABEL,
  RETURN_MEDIA_IMAGE_MAX_COUNT,
  RETURN_MEDIA_IMAGE_MAX_LABEL,
  RETURN_MEDIA_IMAGE_MIME_TYPES,
  RETURN_MEDIA_VIDEO_HINT,
  RETURN_MEDIA_VIDEO_LABEL,
  RETURN_MEDIA_VIDEO_MAX_COUNT,
  RETURN_MEDIA_VIDEO_MAX_LABEL,
  RETURN_MEDIA_VIDEO_MAX_SECONDS,
  RETURN_MEDIA_VIDEO_MIME_TYPES,
  validateReturnMediaImage,
  validateReturnMediaVideo,
  type ReturnMedia,
} from '@/lib/domain';
import { putToSignedUrl } from '@/lib/upload-to-signed-url';
import { readVideoDuration } from '@/lib/video-duration';

// 체험 사진·영상 필드. 공용 AttachmentField에 종류별 값만 얹는 얇은 래퍼라는 점은
// ReturnDocumentField와 같지만, **업로드가 2단계**라는 것이 다르다:
//   1. 서버 액션에서 서명 업로드 URL을 받고 (검증·쿼터도 여기서)
//   2. 브라우저가 그 URL로 파일을 직접 PUT 한다.
// 영상이 50MB까지 오기 때문이다 — Server Action은 bodySizeLimit(11MB)에 걸린다.
//
// 사진과 영상을 **한 칸에 합치지 않은** 이유: 상한(장수·용량)도, 허용 형식도, 검사
// 항목(영상만 길이)도 다르다. 합치면 "최대 10개"가 무엇의 10개인지 말할 수 없고,
// accept에 둘을 다 넣으면 사진 칸에 영상을 넣는 것을 막을 근거가 사라진다.

interface FieldProps {
  values: ReturnMedia[];
  onChange: (next: ReturnMedia[]) => void;
  preservedPaths?: ReadonlySet<string>;
  // AttachmentField로 그대로 넘긴다 — 의미는 그쪽 주석 참고.
  preservedLabel?: string | null;
  replaceable?: boolean;
  disabled?: boolean;
}

// 서명 URL 발급 → 직접 PUT. 실패 사유는 그대로 올려 보내 파일명과 함께 표시된다.
async function uploadMedia(
  file: File,
  kind: 'image' | 'video',
  onProgress?: (ratio: number) => void,
): Promise<{ ok: true; file: ReturnMedia } | { ok: false; error: string }> {
  const signed = await createReturnMediaUploadUrlAction({
    name: file.name,
    type: file.type,
    size: file.size,
    kind,
  });
  if (!signed.ok) return signed;

  const put = await putToSignedUrl(signed.uploadUrl, file, onProgress);
  if (!put.ok) return put;

  // 업로드된 파일의 메타데이터는 서버가 발급 시점에 만들어 돌려준 것을 쓴다 —
  // 클라이언트에서 다시 조립하면 경로가 어긋날 여지가 생긴다.
  return { ok: true, file: signed.media };
}

export function ReturnMediaImageField({
  values,
  onChange,
  preservedPaths,
  preservedLabel,
  replaceable,
  disabled = false,
}: FieldProps) {
  return (
    <AttachmentField<ReturnMedia>
      id="return-media-image"
      label={RETURN_MEDIA_IMAGE_LABEL}
      hint={RETURN_MEDIA_IMAGE_HINT}
      max={RETURN_MEDIA_IMAGE_MAX_COUNT}
      values={values}
      onChange={onChange}
      upload={(file, onProgress) => uploadMedia(file, 'image', onProgress)}
      adapter={{
        validate: validateReturnMediaImage,
        remove: deleteReturnMediaAction,
        accept: RETURN_MEDIA_IMAGE_MIME_TYPES,
        constraintHint: `이미지 · ${RETURN_MEDIA_IMAGE_MAX_LABEL} 이하`,
      }}
      // 선택 항목이라 라벨에 * 를 붙이지 않는다. 사진이 없는 제출도 정상이다.
      required={false}
      disabled={disabled}
      preservedPaths={preservedPaths}
      preservedLabel={preservedLabel}
      replaceable={replaceable}
    />
  );
}

export function ReturnMediaVideoField({
  values,
  onChange,
  preservedPaths,
  preservedLabel,
  replaceable,
  disabled = false,
}: FieldProps) {
  return (
    <AttachmentField<ReturnMedia>
      id="return-media-video"
      label={RETURN_MEDIA_VIDEO_LABEL}
      hint={RETURN_MEDIA_VIDEO_HINT}
      max={RETURN_MEDIA_VIDEO_MAX_COUNT}
      values={values}
      onChange={onChange}
      upload={async (file, onProgress) => {
        // **길이 검사는 업로드를 시작하기 전에** 한다 — 다 올리고 나서 거부하면
        // 현지 모바일 회선에서 그 시간이 통째로 낭비된다. 서버는 파일 바이트를 받지
        // 않아 길이를 확인할 수 없으므로 이 검사는 여기서만 이뤄진다(안내용이고,
        // 실질 방어선은 용량 상한이다 — src/lib/video-duration.ts 주석 참고).
        const duration = await readVideoDuration(file);
        if (duration !== null && duration >= RETURN_MEDIA_VIDEO_MAX_SECONDS) {
          return {
            ok: false,
            error: `${RETURN_MEDIA_VIDEO_MAX_SECONDS}초 미만 영상만 올릴 수 있습니다.`,
          };
        }
        return uploadMedia(file, 'video', onProgress);
      }}
      adapter={{
        validate: validateReturnMediaVideo,
        remove: deleteReturnMediaAction,
        accept: RETURN_MEDIA_VIDEO_MIME_TYPES,
        constraintHint: `영상 · ${RETURN_MEDIA_VIDEO_MAX_SECONDS}초 미만 · ${RETURN_MEDIA_VIDEO_MAX_LABEL} 이하`,
      }}
      required={false}
      disabled={disabled}
      preservedPaths={preservedPaths}
      preservedLabel={preservedLabel}
      replaceable={replaceable}
    />
  );
}
