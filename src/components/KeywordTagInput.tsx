'use client';

import { X } from 'lucide-react';
import { useRef, useState } from 'react';

import { Input } from '@/components/ui/input';
import {
  keywordHashtag,
  normalizeHashtags,
  normalizeKeywords,
  REQUIRED_HASHTAG_MAX,
  REQUIRED_KEYWORD_MAX,
  REQUIRED_KEYWORD_MAX_LENGTH,
} from '@/lib/domain';

// 필수 삽입 키워드·해시태그 입력. 타이핑 후 Enter(또는 쉼표)로 하나씩 태그가 된다.
//
// 리치텍스트 에디터를 쓰지 않는 이유: 이 값은 사람이 읽는 문단이 아니라 **리턴
// 콘텐츠 제목과 기계적으로 대조할 목록**이다. 자유 입력으로 두면 `#캠페인허브`,
// `캠페인허브 (필수)`, `- 캠페인허브` 같은 표기가 섞여 판정이 불가능해진다.
// 저장은 # 없이 정규화된 문자열, 표시할 때만 #을 붙인다.
//
// 두 종류의 차이는 **공백을 구분자로 보느냐**뿐이라 컴포넌트를 나누지 않고 kind로 받는다.
//   keyword — "푸꾸옥 중부 카페"처럼 공백이 값의 일부다(검색어 구문). 스페이스로 확정하지
//             않으므로 띄어쓴 구문을 그대로 입력할 수 있다.
//   hashtag — 해시태그에는 공백이 못 들어간다. "#a #b #c"를 한 줄로 붙여 넣는 입력이
//             가장 흔해 공백을 구분자로 쓴다.
type TagKind = 'keyword' | 'hashtag';

const KIND_CONFIG: Record<
  TagKind,
  { max: number; itemLabel: string; normalize: (raw: readonly string[]) => string[]; hint: string }
> = {
  keyword: {
    max: REQUIRED_KEYWORD_MAX,
    itemLabel: '키워드',
    normalize: normalizeKeywords,
    hint: 'Enter 또는 쉼표로 추가됩니다 · 띄어쓰기가 있는 구문도 그대로 입력하세요',
  },
  hashtag: {
    max: REQUIRED_HASHTAG_MAX,
    itemLabel: '해시태그',
    normalize: normalizeHashtags,
    hint: 'Enter·쉼표·스페이스로 추가됩니다 · "#a #b"처럼 붙여 넣으면 각각 나뉩니다',
  },
};

export function KeywordTagInput({
  value,
  onChange,
  kind = 'keyword',
  disabled = false,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  kind?: TagKind;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { max, itemLabel, normalize, hint } = KIND_CONFIG[kind];
  const remaining = max - value.length;

  const commit = (raw: string) => {
    setError(null);
    // 정규화가 #·공백·중복을 정리한다 — 해시태그는 "#a #b"를 한 번에 붙여 넣어도 둘로 쪼개진다.
    const added = normalize([raw]);
    if (added.length === 0) return;

    const tooLong = added.find((k) => k.length > REQUIRED_KEYWORD_MAX_LENGTH);
    if (tooLong) {
      setError(`${itemLabel}는 ${REQUIRED_KEYWORD_MAX_LENGTH}자 이하여야 합니다.`);
      return;
    }
    // 기존 값과 합쳐 다시 정규화 → 중복은 여기서 걸러진다.
    const next = normalize([...value, ...added]);
    if (next.length === value.length) {
      setError(`이미 등록된 ${itemLabel}입니다.`);
      setDraft('');
      return;
    }
    if (next.length > max) {
      setError(`최대 ${max}개까지 등록할 수 있습니다.`);
      return;
    }
    onChange(next);
    setDraft('');
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // 한글 IME로 입력하는 동안(마지막 음절이 조합 중일 때) 누른 Enter는 **조합을
    // 확정하는 키**다. 이때 태그까지 만들면 입력을 비운 직후 IME가 확정한 글자를
    // 다시 넣어 마지막 글자가 남거나 중복 추가된다. 조합 중에는 어떤 키도 가로채지
    // 않고 IME에 넘긴다 — 확정된 뒤 누르는 Enter가 태그를 만든다.
    if (e.nativeEvent.isComposing) return;

    // 스페이스는 해시태그에서만 구분자다 — 키워드는 공백이 값의 일부라 가로채면
    // "푸꾸옥 중부 카페"를 입력할 수 없게 된다.
    const isSeparator = e.key === 'Enter' || e.key === ',' || (kind === 'hashtag' && e.key === ' ');
    if (isSeparator) {
      // Enter가 폼 전체를 제출하지 않게 막는다 — 이 입력은 태그를 추가할 뿐이다.
      e.preventDefault();
      commit(draft);
      return;
    }
    // 빈 입력에서 Backspace = 마지막 태그 삭제. 태그 입력의 관용 동작이다.
    if (e.key === 'Backspace' && draft === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((keyword) => (
            <li key={keyword}>
              <span className="bg-muted inline-flex items-center gap-1 rounded-full py-1 pr-1 pl-2.5 text-sm">
                {keywordHashtag(keyword)}
                <button
                  type="button"
                  onClick={() => onChange(value.filter((k) => k !== keyword))}
                  disabled={disabled}
                  aria-label={`${keyword} 삭제`}
                  className="text-muted-foreground hover:text-destructive rounded-full p-0.5 disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <Input
        ref={inputRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        // 입력해 두고 저장을 눌러 사라지는 일이 없도록, 포커스를 잃을 때도 확정한다.
        onBlur={() => commit(draft)}
        disabled={disabled || remaining <= 0}
        placeholder={
          remaining <= 0 ? `최대 ${max}개까지 등록했습니다` : `${itemLabel} 입력 후 Enter`
        }
        aria-invalid={Boolean(error)}
      />
      <p className="text-muted-foreground text-xs">
        {hint} · {value.length} / {max}개
      </p>
      {error && <p className="text-destructive text-sm">{error}</p>}
    </div>
  );
}
