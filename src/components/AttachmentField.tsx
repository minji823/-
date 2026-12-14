'use client';

import { Paperclip, X } from 'lucide-react';
import { useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { formatFileSize } from '@/lib/domain';

// 첨부 필드 코어. 리턴 정산 서류(ReturnDocumentField)·상단 노출 캡쳐
// (ReturnCaptureField)·신청/확정 커스텀 필드(ExtraAnswerFields의 file kind)가 이 한
// 벌을 공유한다 — 업로드 오케스트레이션·상한 초과 처리·「이전 제출」 뱃지·실패 문구
// 조립이 미묘해서 복사하면 여러 벌이 서서히 갈라진다.
//
// 1:1 문의 첨부와 같이 **파일을 고르는 즉시 업로드**한다 — 제출 시점에 몰아 올리면
// 5MB × 여러 장이 한 요청에 실려 bodySizeLimit을 넘는다. 아직 ReturnContent 행이
// 없는 시점이지만 소유자 폴더에 올려두므로 문제가 없고, 제출을 그만두면 고아 객체가
// 남되 비공개 버킷이라 열람이 불가능하다.
//
// 두 종류가 **같은 버킷·같은 경로 규칙**을 쓰므로 삭제도 여기서 함께 처리한다.
export interface AttachmentFile {
  path: string;
  name: string;
  size: number;
  mimeType: string;
}

// 종류마다 다른 것만 모은 어댑터. **기본값을 두지 않고 필수로 받는다** — 기본값이
// 있으면 새 첨부 종류에서 `remove`를 빠뜨렸을 때 **다른 버킷의 삭제 액션**이 호출되고,
// Supabase는 없는 객체를 지워도 error를 주지 않아 "지워진 척"만 하고 파일이 남는다.
export interface AttachmentAdapter {
  // 업로드 전 클라이언트 1차 검사. Next가 액션에 닿기 전에 body를 거부하므로 여기서
  // 먼저 본다 — 서버 액션의 같은 검증만 믿으면 우리 문구 대신 프레임워크 에러가 뜬다.
  validate: (file: { size: number; type: string }) => string | null;
  // 목록에서 뺀 파일의 스토리지 삭제. 버킷·소유권 검사가 종류마다 다르다.
  remove: (path: string) => Promise<unknown>;
  // <input accept>에 넣을 MIME 목록. 버킷 allowedMimeTypes에서 파생한 값을 그대로.
  accept: readonly string[];
  // 버튼 옆 제약 안내(예: `이미지 또는 PDF · 5MB 이하`).
  constraintHint: string;
}

export function AttachmentField<T extends AttachmentFile>({
  id,
  label,
  hint,
  max,
  values,
  onChange,
  upload,
  adapter,
  required = true,
  disabled = false,
  invalid = false,
  invalidMessage,
  preservedPaths,
  preservedLabel = '이전 제출',
  replaceable = false,
}: {
  // DOM id 접두사. 같은 화면에 여러 필드가 뜨므로 호출부가 유일한 값을 준다
  // (캡쳐는 링크 카드마다 있어 종류 이름만으로는 충돌한다).
  id: string;
  label: string;
  hint: string;
  max: number;
  values: T[];
  onChange: (next: T[]) => void;
  // 업로드 액션 어댑터. 서류는 docType을 함께 실어야 해서 호출부가 감싼다.
  //
  // onProgress는 **선택**이다 — 부르지 않으면 지금까지처럼 「업로드 중…」만 뜬다.
  // 5MB 첨부는 순식간에 끝나 진행률이 의미가 없지만, 50MB 체험 영상은 표시가 없으면
  // 멈춘 것으로 읽힌다. 서버 액션으로 보내는 경로는 진행률을 알 수 없고(fetch),
  // 서명 URL에 직접 PUT하는 경로만 XHR의 upload.onprogress로 알 수 있다.
  upload: (
    file: File,
    onProgress?: (ratio: number) => void,
  ) => Promise<{ ok: true; file: T } | { ok: false; error: string }>;
  // 검증·삭제·허용 형식. 위 AttachmentAdapter 주석 참고.
  adapter: AttachmentAdapter;
  // 라벨에 * 를 붙일지. 캡쳐는 링크마다 필수가 아니라 제출 전체로 최소 1장이다.
  required?: boolean;
  // 목록에서 빼도 **스토리지에서 지우지 않을** 경로. 두 가지가 달라진다:
  //   1. adapter.remove를 부르지 않는다.
  //   2. 파일명 옆에 preservedLabel 뱃지를 붙인다.
  //
  // 두 가지 사정이 여기 모인다:
  //   · 리턴 제출 — 이전 제출본. 제출 이력이 그 경로를 참조하고 있어 지우면 지난
  //     제출 기록에서 파일이 열리지 않는다. 「이전 제출」로 표시해 다시 올릴 필요가
  //     없음을 알린다.
  //   · 이용 정보 — 이미 저장된 전달 파일. 삭제는 **저장 시 서버 액션이** 처리한다
  //     (여기서 지우면 저장하지 않고 닫았을 때 DB가 죽은 경로를 가리킨다). 사용자에게
  //     알릴 사정이 아니므로 preservedLabel={null}로 뱃지를 끈다.
  preservedPaths?: ReadonlySet<string>;
  // preservedPaths에 걸린 파일에 붙일 뱃지 문구. null이면 뱃지를 그리지 않는다.
  preservedLabel?: string | null;
  // 파일 줄마다 [파일 교체] 버튼을 붙인다. 고른 파일 하나를 올려 **그 자리에서**
  // 바꿔 끼운다(순서 유지). 리턴 제출 내용 수정(검수 대기 중)에서 쓴다 — 빼고 다시
  // 추가하는 두 단계보다 "이 파일을 바꾼다"가 바로 읽힌다. 빠진 파일의 스토리지
  // 처리는 제거(X)와 같은 규칙(preservedPaths)을 따른다.
  replaceable?: boolean;
  disabled?: boolean;
  // 제출을 눌렀는데 비어 있을 때 부모가 켠다. 업로드 실패(error)와는 별개 —
  // 이쪽은 "아직 안 올렸다", 저쪽은 "올리다 실패했다"라 문구가 다르다.
  invalid?: boolean;
  invalidMessage?: string;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  // [파일 교체] 전용 input — 추가용과 달리 항상 한 장만 고른다. 어느 파일을 바꾸는지는
  // 버튼을 누를 때 ref에 적어 두고 change에서 읽는다.
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<T | null>(null);
  // useTransition 대신 useState — 이 컴포넌트는 서버 상태를 즉시 다시 읽지 않고
  // 부모 폼 state만 갱신하므로 transition으로 감쌀 이유가 없다.
  const [uploading, setUploading] = useState(false);
  // 지금 올리는 **한 파일**의 진행률(0~1). 어댑터가 onProgress를 부르지 않으면 계속
  // null이고, 그때는 버튼이 예전처럼 「업로드 중…」만 보여준다.
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remaining = max - values.length;
  const locked = uploading || disabled;

  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    // 같은 파일을 다시 골라도 onChange가 나도록 네이티브 input을 먼저 비운다.
    if (fileInputRef.current) fileInputRef.current.value = '';
    setError(null);
    if (picked.length === 0) return;

    // 남은 칸을 넘겨 고른 분은 올리지 않고 사유를 남긴다 — 조용히 잘라내면
    // "3장 골랐는데 2장만 보인다"가 된다.
    const overflow = picked.length - remaining;
    const files = picked.slice(0, Math.max(0, remaining));

    // Next가 액션에 닿기 전에 body를 거부하므로 클라이언트에서 먼저 본다 —
    // 서버 액션의 같은 검증만 믿으면 우리 문구 대신 프레임워크 에러가 뜬다.
    const rejected: string[] = [];
    const accepted: File[] = [];
    for (const file of files) {
      const problem = adapter.validate(file);
      if (problem) rejected.push(`${file.name} — ${problem}`);
      else accepted.push(file);
    }
    if (overflow > 0) {
      rejected.push(`최대 ${max}개까지만 업로드 할 수 있습니다.`);
    }

    setUploading(true);
    try {
      const uploaded: T[] = [];
      for (const file of accepted) {
        // 파일이 바뀔 때마다 0에서 다시 센다 — 안 비우면 두 번째 파일이 앞 파일의
        // 100%에서 시작하는 것처럼 보인다.
        setProgress(null);
        const result = await upload(file, setProgress);
        if (!result.ok) {
          rejected.push(`${file.name} — ${result.error}`);
          continue;
        }
        uploaded.push(result.file);
      }
      if (uploaded.length > 0) onChange([...values, ...uploaded]);
    } catch {
      rejected.push('업로드 중 문제가 발생했습니다. 다시 시도해주세요.');
    } finally {
      // finally에서 되돌리지 않으면 실패 후 버튼이 영구히 잠긴다.
      setUploading(false);
      setProgress(null);
    }
    if (rejected.length > 0) setError(rejected.join('\n'));
  };

  const onReplaceChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = replaceTargetRef.current;
    if (replaceInputRef.current) replaceInputRef.current.value = '';
    replaceTargetRef.current = null;
    setError(null);
    if (!file || !target) return;

    const problem = adapter.validate(file);
    if (problem) {
      setError(`${file.name} — ${problem}`);
      return;
    }

    setUploading(true);
    try {
      setProgress(null);
      const result = await upload(file, setProgress);
      if (!result.ok) {
        setError(`${file.name} — ${result.error}`);
        return;
      }
      onChange(values.map((d) => (d.path === target.path ? result.file : d)));
      // 밀려난 파일은 제거(X)와 같은 규칙으로 처리한다 — 이미 제출된 파일은 저장 전까지
      // 현재 제출이 참조하므로 남기고, 이번에 새로 올렸던 파일만 지운다.
      if (!preservedPaths?.has(target.path)) void adapter.remove(target.path);
    } catch {
      setError('업로드 중 문제가 발생했습니다. 다시 시도해주세요.');
    } finally {
      setUploading(false);
      setProgress(null);
    }
  };

  const onRemove = (target: T) => {
    // 화면에서 먼저 지우고 스토리지 삭제는 뒤따르게 한다 — 지우기가 실패해도
    // 사용자가 할 일(다시 올리기)은 막히지 않는다.
    onChange(values.filter((d) => d.path !== target.path));
    // 이전 제출본은 이력이 참조하므로 스토리지에 남긴다. 서버도 같은 규칙으로
    // 거절하지만(제출 후 수정 불가) 실패할 요청을 굳이 보내지 않는다.
    if (!preservedPaths?.has(target.path)) void adapter.remove(target.path);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2">
        <Label htmlFor={id}>
          {label}
          {required && ' *'}
        </Label>
        {/* 상한이 1이면 개수를 굳이 세지 않는다 — 여러 장 받는 종류에서만 의미가 있다. */}
        {max > 1 && (
          <span className="text-muted-foreground text-xs">
            {values.length} / {max}
          </span>
        )}
      </div>
      <p className="text-muted-foreground text-xs">{hint}</p>
      <input
        ref={fileInputRef}
        id={id}
        type="file"
        // 상한이 1이면 복수 선택을 열지 않는다 — 골라놓고 하나만 올라가면 혼란스럽다.
        multiple={max > 1}
        accept={adapter.accept.join(',')}
        onChange={onFileChange}
        disabled={locked}
        className="hidden"
      />
      {replaceable && (
        <input
          ref={replaceInputRef}
          type="file"
          accept={adapter.accept.join(',')}
          onChange={onReplaceChange}
          disabled={locked}
          className="hidden"
          aria-hidden
          tabIndex={-1}
        />
      )}
      {values.length > 0 && (
        <ul className="space-y-1">
          {values.map((doc) => (
            <li
              key={doc.path}
              className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
            >
              <Paperclip className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{doc.name}</span>
              {preservedLabel && preservedPaths?.has(doc.path) && (
                <Badge variant="secondary" className="shrink-0 font-normal">
                  {preservedLabel}
                </Badge>
              )}
              <span className="text-muted-foreground shrink-0 text-xs">
                {formatFileSize(doc.size)}
              </span>
              {replaceable && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 shrink-0 px-2 text-xs"
                  disabled={locked}
                  aria-label={`${label} ${doc.name} 파일 교체`}
                  onClick={() => {
                    replaceTargetRef.current = doc;
                    replaceInputRef.current?.click();
                  }}
                >
                  파일 교체
                </Button>
              )}
              <button
                type="button"
                onClick={() => onRemove(doc)}
                disabled={locked}
                aria-label={`${label} ${doc.name} 제거`}
                className="text-muted-foreground hover:text-destructive shrink-0 disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {remaining > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={locked}
            // ui/button이 aria-invalid에 destructive 테두리·링을 물려 둔다 —
            // 신청 폼(ApplicationForm)의 입력 오류 표시와 같은 관례.
            aria-invalid={invalid}
            aria-describedby={invalid ? `${id}-error` : undefined}
          >
            {uploading
              ? progress === null
                ? '업로드 중…'
                : `업로드 중… ${Math.round(progress * 100)}%`
              : values.length > 0
                ? '파일 추가'
                : '파일 선택'}
          </Button>
          <span className="text-muted-foreground text-xs">
            {adapter.constraintHint}
            {max > 1 && ` · ${remaining}개 더 추가할 수 있습니다`}
          </span>
        </div>
      )}
      {/* 미첨부 안내는 제출을 누른 뒤에만 뜬다 — 열자마자 전부 빨갛게 두면
          아직 하지 않은 일을 잘못한 것처럼 읽힌다. */}
      {invalid && invalidMessage && (
        <p id={`${id}-error`} className="text-destructive text-sm">
          {invalidMessage}
        </p>
      )}
      {/* 성공은 토스트로 알리지 않는다 — 위의 파일 줄이 곧 결과 표시이고, 종류를
          연달아 올리면 토스트가 겹쳐 무엇이 올라갔는지 오히려 알기 어렵다. */}
      {error && <p className="text-destructive text-sm whitespace-pre-line">{error}</p>}
    </div>
  );
}
