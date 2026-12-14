'use client';

import { ArrowRight, CheckCircle, XCircle } from 'lucide-react';

import { CollapsibleSection } from '@/components/CollapsibleSection';
import { Badge } from '@/components/ui/badge';
import {
  confirmationHistory,
  formatKstDateTime,
  type ConfirmationHistoryEntry,
  type ConfirmationHistorySource,
  type ExtraApplicationField,
  type LocalizedJsonText,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';

// 확정 정보의 제출·검토 기록. 리턴 콘텐츠의 「지난 제출 기록」
// (ReturnSubmissionHistory)과 같은 자리·같은 규칙이고, 인플루언서 지원내역 상세와
// 어드민 지원자 상세가 함께 쓴다 — 한쪽은 "무엇을 왜 다시 내야 했는지", 다른 쪽은
// "요청한 대로 고쳐 냈는지"를 보지만 필요한 정보가 같다.
//
// 원장(ApplicationChange)에서 도출하므로 별도 이력 표가 없다(§domain.md).
// 「변경 이력」 아코디언에도 같은 줄이 뜨지만 그건 지원건 전체의 원장이고, 여기는
// 확정 정보만 값 단위로 펼쳐 놓은 작업용 시야다 — 검토 폼 바로 옆이라야 관리자가
// 이전 요청과 대조하며 판단할 수 있다(리턴 콘텐츠 검수와 같은 배치).
//
// 지난 기록이라 기본은 접어 둔다 — 지금 해야 할 일(검토 버튼·재제출 폼)이 먼저
// 눈에 들어와야 한다.
export function ConfirmationHistory({
  entries,
  fields,
  // 라벨·선택지 해석 기준. 어드민은 한국어 전용이라 DEFAULT_LOCALE을 넘긴다.
  locale,
}: {
  // 최신순. 두 화면 모두 원장을 그 순서로 들고 있다.
  entries: readonly ConfirmationHistorySource[];
  fields: readonly ExtraApplicationField[];
  locale: Locale;
}) {
  const pick = (v: LocalizedJsonText) => pickLocale(locale, v);
  const history = confirmationHistory(entries, fields, pick);
  if (history.length === 0) return null;

  return (
    <CollapsibleSection
      value="confirmation-history"
      title="확정 정보 제출 기록"
      count={history.length}
    >
      <ConfirmationHistoryList entries={history} />
    </CollapsibleSection>
  );
}

// 기록 카드 목록. 아코디언 껍데기 없이 쓰는 자리가 있어 분리했다 — 마이페이지는
// 「이력 보기」 모달에서 제목 아래 바로 그리고, 어드민 상세만 접어 둔다.
export function ConfirmationHistoryList({ entries }: { entries: ConfirmationHistoryEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <ul className="flex flex-col gap-3">
      {entries.map((entry) => (
        // 기록 하나가 곧 카드 하나다 — 값 목록이 붙어 세로로 길어지는데 구분선만
        // 으로는 어디부터 어디까지가 한 건인지 흐려진다(제출 기록과 같은 이유).
        <li key={entry.id} className="space-y-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2">
            {entry.kind === 'review' ? (
              entry.approved ? (
                <Badge className="bg-success gap-1">
                  <CheckCircle className="h-3 w-3" />
                  승인
                </Badge>
              ) : (
                <Badge variant="destructive" className="gap-1">
                  <XCircle className="h-3 w-3" />
                  재제출 요청
                </Badge>
              )
            ) : (
              <Badge variant="outline">확정 정보 제출</Badge>
            )}
            <span className="text-muted-foreground text-xs">
              {formatKstDateTime(entry.at)} · {entry.byAdmin ? '관리자' : '본인'}
            </span>
          </div>

          {/* 재제출 사유는 인플루언서에게 그대로 전달되는 문구다(§domain.md). */}
          {entry.reason && (
            <div className="bg-muted rounded p-2.5 text-sm">
              <div className="text-muted-foreground mb-1 text-xs">재제출 사유</div>
              <p className="whitespace-pre-wrap">{entry.reason}</p>
            </div>
          )}

          {/* 무엇이 무엇으로 바뀌었는지. 개수 요약이 아니라 값을 그대로 보여줘야
                "요청한 항목을 실제로 고쳤는지"를 이 자리에서 판단할 수 있다. */}
          {entry.changes && (
            <ul className="flex flex-col gap-1.5 text-sm">
              {entry.changes.map((c) => (
                <li key={c.fieldId} className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground text-xs">{c.label}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {/* 이전 값은 취소선으로 눌러 둔다 — 나란히 두면 어느 쪽이
                          현재 값인지 매번 화살표를 따라가 확인해야 한다. */}
                    <span className="text-muted-foreground line-through">
                      {c.before || '(없음)'}
                    </span>
                    <ArrowRight className="text-muted-foreground h-3 w-3 shrink-0" />
                    <span className="font-medium break-all">{c.after || '(없음)'}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}
