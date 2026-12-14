'use client';

import { ConfirmationHistoryList } from '@/components/ConfirmationHistory';
import { ReturnAttemptList } from '@/components/ReturnSubmissionHistory';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  changeEntryDiff,
  changeEntryReasonLabel,
  changeEntryTitle,
  confirmationHistory,
  formatKstDateTime,
  isConfirmationChange,
  type CampaignType,
  type ConfirmationHistoryEntry,
  type ExtraApplicationField,
  type LocalizedJsonText,
  type PublicApplicationChangeEntry,
  type ReturnContentAttempt,
} from '@/lib/domain';
import type { Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';

// 지원건의 지난 기록을 모아 보는 창.
//
// 예전에는 이 셋이 상세 본문에 아코디언으로 흩어져 있었다. 캠페인을 진행하며 봐야
// 하는 정보(진행 안내·제출 폼·확정 정보) 사이에 과거 기록이 끼어 무엇이 지금
// 필요한 값인지 흐려졌고, 아코디언이 늘수록 세로 리듬을 맞추기도 어려웠다.
// **지금 필요한 것은 본문에, 지나간 것은 이 창에** 둔다 (2026-08-31 결정).
//
// 창 안에서는 아코디언을 쓰지 않고 제목 아래 바로 펼친다 — 이 창을 여는 이유가
// 기록을 보는 것인데 또 한 번 접어 두면 두 번 눌러야 한다.
//
// **현재 제출은 여기 없다.** 그건 과거가 아니라 지금 낸 것이라 상세 본문에 남는다
// (MyApplicationDetailView의 「제출한 내용」).
export function ApplicationHistoryDialog({
  open,
  onOpenChange,
  campaignType,
  changeHistory,
  confirmationFields,
  pastAttempts,
  applicationId,
  locale,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  campaignType: CampaignType;
  // 지원건 원장(최신순). 신청 수정·일정 변경·참여 취소·확정 정보 수정이 함께 쌓인다.
  changeHistory: PublicApplicationChangeEntry[];
  // 확정 정보 기록을 값 단위로 풀어내는 데 필요한 정의.
  confirmationFields: readonly ExtraApplicationField[];
  // **지난** 제출 회차만. 현재 제출은 본문이 담당한다.
  pastAttempts: ReturnContentAttempt[];
  applicationId: string;
  locale: Locale;
}) {
  const pick = (v: LocalizedJsonText) => pickLocale(locale, v);
  const confirmEntries: ConfirmationHistoryEntry[] = confirmationHistory(
    changeHistory,
    confirmationFields,
    pick,
  );
  // 확정 정보 줄은 아래 전용 섹션이 값 단위로 보여준다 — 여기 두면 한 창에서 같은
  // 기록이 두 번 나온다.
  const generalChanges = changeHistory.filter((e) => !isConfirmationChange(e.type));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] gap-0 overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="mb-4">
          <DialogTitle>이력</DialogTitle>
          <DialogDescription>
            이 지원건에 지금까지 일어난 변경과 지난 제출 기록입니다.
          </DialogDescription>
        </DialogHeader>

        {/* 위에서 아래로 「무엇이 바뀌었나 → 확정 정보는 어떻게 오갔나 → 지난 제출」
            순. 앞의 둘은 선정 직후부터 쌓이고 마지막은 리턴 단계에서만 생긴다. */}
        <div className="flex flex-col gap-6">
          {generalChanges.length > 0 && (
            <Section title="변경 이력" count={generalChanges.length}>
              <ul className="flex flex-col gap-4">
                {generalChanges.map((entry) => (
                  <li key={entry.id} className="border-muted border-l-2 pl-2.5 text-sm">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{changeEntryTitle(entry, campaignType)}</span>
                      <span className="text-muted-foreground text-xs">
                        {formatKstDateTime(entry.at)} · {entry.byAdmin ? '관리자' : '본인'}
                      </span>
                    </div>
                    {changeEntryDiff(entry) && (
                      <p className="text-muted-foreground">{changeEntryDiff(entry)}</p>
                    )}
                    {entry.reason && <p className="break-words">사유: {entry.reason}</p>}
                    {entry.rejectReason && (
                      <p className="break-words">
                        {changeEntryReasonLabel(entry.type)}: {entry.rejectReason}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {confirmEntries.length > 0 && (
            <Section title="확정 정보 제출 기록" count={confirmEntries.length}>
              <ConfirmationHistoryList entries={confirmEntries} />
            </Section>
          )}

          {pastAttempts.length > 0 && (
            <Section title="지난 제출 기록" count={pastAttempts.length}>
              <ReturnAttemptList applicationId={applicationId} attempts={pastAttempts} />
            </Section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">
        {title} <span className="text-muted-foreground font-normal">{count}건</span>
      </h3>
      {children}
    </section>
  );
}
