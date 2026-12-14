'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  CAMPAIGN_EXTRA_LABEL_MAX_LENGTH,
  CAMPAIGN_EXTRA_SECTION_MAX_LENGTH,
  type CampaignExtraSectionKind,
} from '@/lib/domain';
import { LOCALE_LABELS, type Locale, type LocalizedText } from '@/lib/i18n/config';

// 추가 필드 카드의 로케일별 입력 행. **locales 배열을 받는 게 핵심**이다 — 카드가
// 이 컴포넌트를 두 번 부른다: ['ko']는 항상 보이는 자리에, ['en','vi']는 접힘 안에.
// 그래서 보이는 절반과 접힌 절반의 마크업이 구조적으로 같아진다(따로 짜면 어긋난다).
//
// en/vi는 필수가 아니다 — ko가 정본이고 비면 ko로 폴백한다(i18n/config.ts 규약).
// 접힘 안에 있어 강제로 열 수단이 없으므로 필수로 만들면 "에러는 뜨는데 필드가 안
// 보이는" 상태가 된다.
export function ExtraFieldLocaleInputs({
  locales,
  idPrefix,
  label,
  onLabelChange,
  value,
  onValueChange,
  valueKind,
  valueFieldLabel = '내용',
  valueRequired = true,
  labelPlaceholder,
  labelMaxLength = CAMPAIGN_EXTRA_LABEL_MAX_LENGTH,
  valueMaxLength,
  disabled = false,
}: {
  locales: readonly Locale[];
  // `extraSection-${field.id}` — 한 폼에 카드가 여러 개라 DOM id 충돌을 막는다.
  idPrefix: string;
  label: LocalizedText;
  onLabelChange: (next: LocalizedText) => void;
  // 아래 셋은 텍스트 카드에서만 넘긴다. 일정 카드는 값이 날짜(언어 무관)라 생략.
  value?: LocalizedText;
  onValueChange?: (next: LocalizedText) => void;
  valueKind?: CampaignExtraSectionKind;
  // 값 입력의 라벨 문구. 설명·비고처럼 "내용"이 아닌 자리에 재사용할 때 바꾼다.
  valueFieldLabel?: string;
  // ko 값이 필수인지(별표 표시용). 설명처럼 선택 입력이면 false.
  valueRequired?: boolean;
  labelPlaceholder?: string;
  // 상한은 호출부가 정한다 — 표시 필드(라벨 40자)와 신청 필드(60자)가 다르다.
  labelMaxLength?: number;
  valueMaxLength?: number;
  disabled?: boolean;
}) {
  const hasValue = value !== undefined && onValueChange !== undefined && valueKind !== undefined;
  const valueMax =
    valueMaxLength ?? (valueKind ? CAMPAIGN_EXTRA_SECTION_MAX_LENGTH[valueKind] : undefined);

  return (
    <>
      {locales.map((l) => (
        <div key={l} className="space-y-2">
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-label-${l}`} className="text-xs">
              라벨 ({LOCALE_LABELS[l]}){l === 'ko' ? ' *' : ''}
            </Label>
            <Input
              id={`${idPrefix}-label-${l}`}
              value={label[l]}
              maxLength={labelMaxLength}
              disabled={disabled}
              placeholder={l === 'ko' ? (labelPlaceholder ?? '예) 사전 미팅 기간') : ''}
              onChange={(e) => onLabelChange({ ...label, [l]: e.target.value })}
            />
          </div>

          {hasValue && (
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-value-${l}`} className="text-xs">
                {valueFieldLabel} ({LOCALE_LABELS[l]}){l === 'ko' && valueRequired ? ' *' : ''}
              </Label>
              {valueKind === 'textarea' ? (
                <Textarea
                  id={`${idPrefix}-value-${l}`}
                  value={value[l]}
                  maxLength={valueMax}
                  disabled={disabled}
                  rows={4}
                  onChange={(e) => onValueChange({ ...value, [l]: e.target.value })}
                />
              ) : (
                <Input
                  id={`${idPrefix}-value-${l}`}
                  value={value[l]}
                  maxLength={valueMax}
                  disabled={disabled}
                  onChange={(e) => onValueChange({ ...value, [l]: e.target.value })}
                />
              )}
              <p className="text-muted-foreground text-right text-xs tabular-nums">
                {value[l].length} / {valueMax}
              </p>
            </div>
          )}
        </div>
      ))}
    </>
  );
}
