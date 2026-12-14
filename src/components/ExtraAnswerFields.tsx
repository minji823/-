'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { AttachmentField } from '@/components/AttachmentField';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  deleteApplicationAttachmentAction,
  uploadApplicationAttachmentAction,
} from '@/lib/actions/application-attachments';
import {
  containsGoogleMapsLink,
  emptyExtraAnswerDraft,
  EXTRA_ANSWER_FILE_MAX_LABEL,
  EXTRA_ANSWER_FILE_MIME_TYPES,
  EXTRA_APPLICATION_ANSWER_MAX_LENGTH,
  extraFileLimit,
  validateExtraAnswerFile,
  type ExtraAnswerDrafts,
  type ExtraApplicationField,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';

// 캠페인이 정의한 추가 수집 필드의 **입력 UI**. 신청 폼과 검토 대기 단계의 수정 폼이
// 같은 컴포넌트를 쓴다 — 두 폼이 같은 필드를 각자 그리면 검증 규칙과 마크업이 갈라진다
// (지금 이용일·인원 입력이 이미 두 곳에 복붙돼 있는 게 그 예다).
//
// 라벨·설명·선택지는 정의에 {ko,en,vi}로 들어 있어 여기서 pickLocale로 해석한다.
// 신청 폼은 인플루언서가 보는 화면이라 활성 로케일이 기준이다.
export function ExtraAnswerFields({
  fields,
  drafts,
  onChange,
  locale,
  disabled = false,
  idPrefix = 'extra-answer',
  applicationId,
}: {
  fields: readonly ExtraApplicationField[];
  drafts: ExtraAnswerDrafts;
  onChange: (next: ExtraAnswerDrafts) => void;
  locale: Locale;
  disabled?: boolean;
  idPrefix?: string;
  // 첨부(kind === 'file')를 어느 지원건에 올리는지. **신청 폼에서는 없다** — 아직
  // Application 행이 없어서다(그때는 업로더 본인이 파일 주인이 된다). 확정 폼·수정
  // 폼·관리자 보강에서는 넘겨야 관리자가 대신 올린 파일이 지원자 폴더로 들어간다.
  applicationId?: string;
}) {
  const t = useTranslations();
  // 구글맵 링크 입력란의 인라인 에러는 **입력 중인 칸에는 띄우지 않는다** — 한 글자
  // 칠 때마다 빨간 문구가 뜨면 붙여 넣기도 전에 혼난다. 칸을 벗어나면(제출 버튼을
  // 누르는 순간 포함) 뜨고, 이미 채워진 값으로 열린 수정 창에서는 처음부터 보인다.
  const [focusedId, setFocusedId] = useState<string | null>(null);

  if (fields.length === 0) return null;

  const patch = (id: string, next: Partial<ExtraAnswerDrafts[string]>) =>
    onChange({ ...drafts, [id]: { ...(drafts[id] ?? emptyExtraAnswerDraft()), ...next } });

  // 비어 있으면 여기서 말하지 않는다 — 필수 여부는 제출 검증(validateExtraApplicationAnswers)이
  // 맡고, 필수가 아닌 질문은 비워서 내도 된다.
  const mapLinkInvalid = (fieldId: string, text: string) =>
    focusedId !== fieldId && text.trim() !== '' && !containsGoogleMapsLink(text);

  return (
    <div className="flex flex-col gap-4">
      {fields.map((f) => {
        const d = drafts[f.id] ?? emptyExtraAnswerDraft();
        const id = `${idPrefix}-${f.id}`;
        const label = pickLocale(locale, f.label);
        const description = f.description ? pickLocale(locale, f.description) : '';

        return (
          <div key={f.id} className="space-y-2">
            {/* 첨부는 AttachmentField가 라벨·안내를 자기 형식으로 그린다 —
                여기서 또 그리면 라벨이 두 번 나온다. */}
            {f.kind !== 'file' && (
              <>
                <Label htmlFor={id}>
                  {label}
                  {f.required && ' *'}
                </Label>
                {description && <p className="text-muted-foreground text-xs">{description}</p>}
              </>
            )}

            {(f.kind === 'text' || f.kind === 'textarea') &&
              (f.kind === 'textarea' ? (
                <Textarea
                  id={id}
                  value={d.text}
                  rows={4}
                  maxLength={EXTRA_APPLICATION_ANSWER_MAX_LENGTH.textarea}
                  disabled={disabled}
                  onChange={(e) => patch(f.id, { text: e.target.value })}
                />
              ) : (
                <Input
                  id={id}
                  value={d.text}
                  maxLength={EXTRA_APPLICATION_ANSWER_MAX_LENGTH.text}
                  disabled={disabled}
                  onChange={(e) => patch(f.id, { text: e.target.value })}
                />
              ))}

            {f.kind === 'map_link' && (
              <>
                <Textarea
                  id={id}
                  value={d.text}
                  // 「OO호텔 로비 + 링크」처럼 메모를 곁들일 수 있게 두 줄로 연다.
                  rows={2}
                  maxLength={EXTRA_APPLICATION_ANSWER_MAX_LENGTH.map_link}
                  placeholder="https://maps.app.goo.gl/..."
                  disabled={disabled}
                  aria-invalid={mapLinkInvalid(f.id, d.text) || undefined}
                  aria-describedby={`${id}-hint`}
                  onFocus={() => setFocusedId(f.id)}
                  onBlur={() => setFocusedId((cur) => (cur === f.id ? null : cur))}
                  onChange={(e) => patch(f.id, { text: e.target.value })}
                />
                <p id={`${id}-hint`} className="text-muted-foreground text-xs">
                  {t('campaign.mapLinkHint')}
                </p>
                {mapLinkInvalid(f.id, d.text) && (
                  <p className="text-destructive text-xs">{t('campaign.mapLinkInvalid')}</p>
                )}
              </>
            )}

            {f.kind === 'date' && (
              <DatePicker
                id={id}
                value={d.date}
                disabled={disabled}
                onChange={(v) => patch(f.id, { date: v })}
              />
            )}

            {f.kind === 'date_range' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <DatePicker
                  id={id}
                  value={d.date}
                  disabled={disabled}
                  placeholder="시작일"
                  onChange={(v) => patch(f.id, { date: v })}
                />
                <DatePicker
                  id={`${id}-end`}
                  value={d.endDate}
                  disabled={disabled}
                  placeholder="종료일"
                  // 애초에 역전을 못 고르게 한다 — 서버도 같은 규칙을 재검증한다.
                  fromDate={d.date || undefined}
                  onChange={(v) => patch(f.id, { endDate: v })}
                />
              </div>
            )}

            {f.kind === 'file' && (
              <AttachmentField
                id={id}
                label={label}
                // 설명이 있으면 그걸, 없으면 형식 제약을 안내로 쓴다.
                hint={description || `이미지 또는 PDF · ${EXTRA_ANSWER_FILE_MAX_LABEL} 이하`}
                max={extraFileLimit(f)}
                values={d.files}
                onChange={(files) => patch(f.id, { files })}
                upload={async (file) => {
                  const fd = new FormData();
                  fd.append('file', file);
                  if (applicationId) fd.append('applicationId', applicationId);
                  return uploadApplicationAttachmentAction(fd);
                }}
                adapter={{
                  validate: validateExtraAnswerFile,
                  remove: (path) => deleteApplicationAttachmentAction(path, applicationId),
                  accept: EXTRA_ANSWER_FILE_MIME_TYPES,
                  constraintHint: `이미지 또는 PDF · ${EXTRA_ANSWER_FILE_MAX_LABEL} 이하`,
                }}
                required={f.required}
                disabled={disabled}
              />
            )}

            {f.kind === 'select' && (
              <Select
                // Radix Select은 빈 문자열을 값으로 받지 않는다 — 미선택은 undefined다.
                value={d.optionIndex || undefined}
                disabled={disabled}
                onValueChange={(v) => patch(f.id, { optionIndex: v })}
              >
                <SelectTrigger id={id}>
                  <SelectValue placeholder="선택해주세요" />
                </SelectTrigger>
                <SelectContent>
                  {(f.options ?? []).map((o, i) => (
                    // 선택지 문구는 중복될 수 있으니 인덱스를 값·키로 쓴다. 저장 시
                    // 인덱스와 함께 문구 스냅샷도 남겨 나중에 선택지가 바뀌어도
                    // "무엇을 골랐는지"가 남는다.
                    <SelectItem key={i} value={String(i)}>
                      {pickLocale(locale, o)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        );
      })}
    </div>
  );
}
