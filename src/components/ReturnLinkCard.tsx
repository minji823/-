'use client';

import { X } from 'lucide-react';
import { useEffect } from 'react';

import { ReturnCaptureField } from '@/components/ReturnCaptureField';
import {
  ReturnKeywordStatus,
  useReturnKeywordCheck,
  type KeywordCheckState,
} from '@/components/ReturnKeywordStatus';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/components/ui/utils';
import type { ReturnCapture } from '@/lib/domain';

// 제출 폼에서 편집 중인 후기 글 한 건.
//
// **key는 배열 인덱스가 아니라 안정 id다.** React key·키워드 검사 결과·캡쳐 필드의
// DOM id가 전부 여기 걸리는데, 인덱스로 잡으면 가운데 링크를 지웠을 때 뒤 링크가
// 앞 링크의 검사 결과와 캡쳐를 물려받는다 — 에러 없이 틀린 데이터가 제출된다.
export interface ReturnLinkDraft {
  key: string;
  url: string;
  bannerInserted: boolean;
  captures: ReturnCapture[];
}

// 링크마다 컴포넌트를 하나 두는 이유: useReturnKeywordCheck는 훅이라 배열 루프에서
// 부를 수 없다. 검사 결과는 onKeywordState로 부모에 올려 제출 전 확인 창 판정에 쓴다.
export function ReturnLinkCard({
  applicationId,
  link,
  index,
  removable,
  showCaptures,
  disabled,
  invalid,
  onChange,
  onRemove,
  onKeywordState,
  preservedPaths,
  preservedLabel,
  replaceable,
}: {
  applicationId: string;
  link: ReturnLinkDraft;
  index: number;
  // 최소 1건이라 마지막 하나는 지울 수 없다. 비활성 버튼 대신 아예 감춘다 —
  // 왜 못 지우는지 설명할 필요가 없어진다.
  removable: boolean;
  showCaptures: boolean;
  disabled: boolean;
  invalid: boolean;
  onChange: (next: ReturnLinkDraft) => void;
  onRemove: () => void;
  // 부모에서 useCallback으로 고정해야 한다 — 매 렌더 새 함수면 아래 effect가 계속 돈다.
  onKeywordState: (key: string, state: KeywordCheckState) => void;
  preservedPaths?: ReadonlySet<string>;
  // 캡쳐 칸(AttachmentField)으로 그대로 넘긴다 — 의미는 그쪽 주석 참고.
  preservedLabel?: string | null;
  replaceable?: boolean;
}) {
  // 후기 URL을 입력하고 잠시 멈추면 글을 조회해 필수 키워드를 대조한다. 결과는
  // 안내일 뿐 제출을 막지 않는다.
  const keywordCheck = useReturnKeywordCheck(applicationId, link.url);

  useEffect(() => {
    onKeywordState(link.key, keywordCheck);
  }, [onKeywordState, link.key, keywordCheck]);

  const urlId = `link-${link.key}-url`;

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">링크 {index + 1}</span>
        {removable && (
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label={`링크 ${index + 1} 삭제`}
            className="text-muted-foreground hover:text-destructive disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor={urlId}>후기 URL *</Label>
        {/* 네이티브 required는 쓰지 않는다 — 브라우저 말풍선이 먼저 뜨면 onSubmit이
            돌지 않아 서류 오류가 함께 보이지 않는다. 한 번 눌러 전부 빨개지도록
            우리가 검증한다. */}
        <Input
          id={urlId}
          type="url"
          value={link.url}
          onChange={(e) => onChange({ ...link, url: e.target.value })}
          placeholder="https://blog.naver.com/..."
          disabled={disabled}
          aria-invalid={invalid}
        />
        {invalid && <p className="text-destructive text-sm">후기 URL을 입력해주세요.</p>}
        <ReturnKeywordStatus state={keywordCheck} />
      </div>

      {showCaptures && (
        <ReturnCaptureField
          id={`capture-${link.key}`}
          values={link.captures}
          disabled={disabled}
          preservedPaths={preservedPaths}
          preservedLabel={preservedLabel}
          replaceable={replaceable}
          onChange={(captures) => onChange({ ...link, captures })}
        />
      )}

      <label className="flex cursor-pointer items-center justify-start gap-2 px-1">
        <Checkbox
          id={`banner-${link.key}`}
          checked={link.bannerInserted}
          disabled={disabled}
          onCheckedChange={(v) => onChange({ ...link, bannerInserted: v === true })}
          className="size-4"
        />
        <span
          className={cn('text-sm font-medium', { 'text-muted-foreground': !link.bannerInserted })}
        >
          이 포스팅에 스폰서 배너를 삽입하여 작성했습니다.
        </span>
      </label>
    </div>
  );
}
