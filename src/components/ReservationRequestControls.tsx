'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { cn } from '@/components/ui/utils';
import {
  completeReservationReviewAction,
  getReservationReviewDraftAction,
  resendReservationMessageAction,
  type ReservationActionResult,
  type ReservationReviewDraft,
  type ReservationReviewResult,
} from '@/lib/actions/reservation-requests';
import {
  formatKstDateTime,
  formatReservationDateTime,
  RESERVATION_ACTIVITY_NAME_MAX_LENGTH,
  RESERVATION_HEADCOUNT_MAX,
  RESERVATION_ITEM_NAME_MAX_LENGTH,
  RESERVATION_MESSAGE_KIND_LABEL,
  RESERVATION_NOTE_MAX_LENGTH,
  RESERVATION_SHEET_CATEGORIES,
  RESERVATION_SHEET_CATEGORY_LABEL,
  reservationBadgeLabel,
  reservationSheetBadgeLabel,
  type ReservationMessageEntry,
  type ReservationSheetCategory,
  type ReservationState,
} from '@/lib/domain';

// 예약 요청 — 어드민 지원 목록 행과 지원자 상세 창이 함께 쓴다.
// 관리자 전용이다: 상태(ReservationState)는 관리자 응답에만 실리고, 액션도 requireAdmin이다.

const SHEET_NAME = '예약 현황 시트(협찬_캠페인허브)';

// [다시 보내기] 결과 토스트.
function toastResend(result: ReservationActionResult, kindLabel: string): boolean {
  if (!result.ok) {
    toast.error(result.error);
    return false;
  }
  if (result.status === 'sent')
    toast.success(`「${kindLabel}」 건을 Lark 예약 문서에 기록했습니다.`);
  else if (result.status === 'unassigned') {
    toast.warning(
      '예약 담당자가 지정되지 않아 기록하지 않았습니다. 캠페인에 담당자를 지정한 뒤 [다시 보내기]를 눌러 주세요.',
    );
  } else {
    toast.error(`「${kindLabel}」 기록에 실패했습니다. [다시 보내기]로 다시 기록할 수 있습니다.`);
  }
  return true;
}

// [검수 완료] 결과 토스트 — 메시지와 시트 결과를 한 번에 알린다.
function toastReview(result: ReservationReviewResult): boolean {
  if (!result.ok) {
    toast.error(result.error);
    return false;
  }
  const sheet = result.sheetSynced
    ? '예약 현황 시트에 추가했습니다.'
    : '예약 현황 시트 기록은 대기 중입니다(자동으로 다시 시도합니다).';
  switch (result.messageStatus) {
    case 'sent':
      (result.sheetSynced ? toast.success : toast.warning)(
        `예약 요청을 Lark 예약 문서에 기록했습니다. ${sheet}`,
      );
      break;
    case 'unassigned':
      toast.warning(
        `예약 담당자가 지정되지 않아 Lark 예약 문서에는 기록하지 않았습니다. ${sheet} 담당자를 지정한 뒤 [다시 보내기]를 눌러 주세요.`,
      );
      break;
    case 'failed':
      toast.error(
        `예약 요청을 Lark 예약 문서에 기록하지 못했습니다. [다시 보내기]로 다시 기록할 수 있습니다. ${sheet}`,
      );
      break;
    default:
      (result.sheetSynced ? toast.success : toast.warning)(sheet);
  }
  return true;
}

// 배지 — 「예약 요청 완료」 / 「발송 실패」 / 「예약 담당자 미지정」.
export function ReservationStatusBadge({
  entry,
  className,
}: {
  entry: ReservationMessageEntry;
  className?: string;
}) {
  const tone =
    entry.status === 'sent'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
      : entry.status === 'unassigned' || entry.status === 'held'
        ? 'border-amber-300 bg-amber-50 text-amber-800'
        : entry.status === 'voided'
          ? 'border-muted bg-muted text-muted-foreground'
          : 'border-red-300 bg-red-50 text-red-700';
  return (
    <Badge
      variant="outline"
      className={cn('px-1.5 py-0 text-[10px] font-semibold whitespace-nowrap', tone, className)}
      title={entry.error ? `실패 사유: ${entry.error}` : undefined}
    >
      {reservationBadgeLabel(entry)}
    </Badge>
  );
}

// 「예약 완료」 — 시트에서 담당자가 「예약완료」를 체크한 건. 표시 전용이다(지원 상태는
// 「참여 확정」 그대로).
function ReservationCompletedBadge() {
  return (
    <Badge
      variant="outline"
      className="border-sky-300 bg-sky-50 px-1.5 py-0 text-[10px] font-semibold whitespace-nowrap text-sky-700"
      title="예약 현황 시트에서 「예약완료」가 체크된 건입니다."
    >
      예약 완료
    </Badge>
  );
}

function ReservationSheetBadge({ state }: { state: ReservationState }) {
  const label = state.sheet ? reservationSheetBadgeLabel(state.sheet) : null;
  if (!label || !state.sheet) return null;
  return (
    <Badge
      variant="outline"
      className={cn(
        'px-1.5 py-0 text-[10px] font-semibold whitespace-nowrap',
        state.sheet.error
          ? 'border-red-300 bg-red-50 text-red-700'
          : 'border-amber-300 bg-amber-50 text-amber-800',
      )}
      title={state.sheet.error ? `실패 사유: ${state.sheet.error}` : undefined}
    >
      {label}
    </Badge>
  );
}

// 목록 상태 칸에 붙는 줄(예약 완료 · 기록 결과 + 시각 · 시트 대기).
export function ReservationStatusLine({ state }: { state: ReservationState }) {
  if (!state.latest && !state.sheet) return null;
  // 예약이 끝난 건은 「예약 완료」 하나로 충분하다 — 발송 완료 배지·시각까지 쌓으면 행이
  // 두꺼워진다. 다만 마지막 카드가 보내지지 않은 채(실패·대기·미지정)면 처리할 일이
  // 남아 있으므로 그대로 보인다. 상세 섹션에는 전체 기록이 남는다.
  const latest = state.completed && state.latest?.status === 'sent' ? undefined : state.latest;
  return (
    <div className="flex flex-col items-start gap-0.5">
      {state.completed && <ReservationCompletedBadge />}
      {latest && <ReservationStatusBadge entry={latest} />}
      {latest?.sentAt && (
        <span className="text-muted-foreground text-[10px]">
          {formatKstDateTime(latest.sentAt)}
        </span>
      )}
      <ReservationSheetBadge state={state} />
    </div>
  );
}

// 상세 섹션 머리의 배지 묶음.
export function ReservationSectionBadges({ state }: { state: ReservationState }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {state.completed && <ReservationCompletedBadge />}
      {state.latest && <ReservationStatusBadge entry={state.latest} />}
      <ReservationSheetBadge state={state} />
    </span>
  );
}

// 상세 섹션 — 예약 담당자가 보는 Lark Base 레코드로 가는 링크.
export function ReservationLarkRecordLink({ state }: { state: ReservationState }) {
  if (!state.lark?.recordUrl) return null;
  return (
    <a
      href={state.lark.recordUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary text-sm underline-offset-2 hover:underline"
    >
      Lark 예약 레코드 열기 ↗
    </a>
  );
}

// [검수 완료] · [다시 보내기] 버튼. 행·상세 어디서든 같은 동작을 한다.
export function ReservationActionButtons({
  applicationId,
  state,
  size = 'sm',
  onDone,
}: {
  applicationId: string;
  state: ReservationState;
  size?: 'sm' | 'default';
  // 처리 뒤 부모가 할 일(상세 창 닫기 등). 없으면 목록만 새로 그린다.
  onDone?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ReservationReviewDraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [pending, startTransition] = useTransition();

  // 창을 열면서 초기값(블로그 닉네임 포함)을 서버에서 받아 온다.
  const openReview = () => {
    setDraft(null);
    setLoadError(null);
    setOpen(true);
    startLoading(async () => {
      const result = await getReservationReviewDraftAction({ applicationId });
      if (result.ok) setDraft(result.draft);
      else setLoadError(result.error);
    });
  };

  const finish = () => {
    router.refresh();
    onDone?.();
  };

  const resend = () => {
    const kindLabel = state.resend ? RESERVATION_MESSAGE_KIND_LABEL[state.resend.kind] : '';
    startTransition(async () => {
      const result = await resendReservationMessageAction({ applicationId });
      if (toastResend(result, kindLabel)) finish();
    });
  };

  if (!state.reviewable && !state.resend) return null;

  return (
    <>
      {state.reviewable && (
        <Button size={size} disabled={pending} onClick={openReview}>
          검수 완료
        </Button>
      )}
      {state.resend && (
        <Button size={size} variant="outline" disabled={pending} onClick={resend}>
          {pending
            ? '보내는 중…'
            : state.resend.held
              ? `${RESERVATION_MESSAGE_KIND_LABEL[state.resend.kind]} 보내기`
              : '다시 보내기'}
        </Button>
      )}

      {open && (
        <ReservationReviewDialog
          applicationId={applicationId}
          draft={draft}
          loading={loading}
          loadError={loadError}
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            finish();
          }}
        />
      )}
    </>
  );
}

// [검수 완료] 창. 초기값이 도착하면 폼을 그린다 — 폼의 입력 상태는 그 값으로 시작한다.
function ReservationReviewDialog({
  applicationId,
  draft,
  loading,
  loadError,
  onClose,
  onDone,
}: {
  applicationId: string;
  draft: ReservationReviewDraft | null;
  loading: boolean;
  loadError: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [pending, setPending] = useState(false);
  return (
    <Dialog open onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>검수 완료 · 예약 요청</DialogTitle>
          <DialogDescription>
            {draft ? describe(draft) : loading ? '불러오는 중…' : ''}
          </DialogDescription>
        </DialogHeader>
        {loadError && <p className="text-sm text-red-600">{loadError}</p>}
        {draft ? (
          <ReservationReviewForm
            applicationId={applicationId}
            draft={draft}
            onPendingChange={setPending}
            onClose={onClose}
            onDone={onDone}
          />
        ) : (
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              취소
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ReservationReviewForm({
  applicationId,
  draft,
  onPendingChange,
  onClose,
  onDone,
}: {
  applicationId: string;
  draft: ReservationReviewDraft;
  onPendingChange: (pending: boolean) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const [activityName, setActivityName] = useState(draft.activityName);
  const [category, setCategory] = useState<ReservationSheetCategory | ''>(draft.category ?? '');
  const [itemName, setItemName] = useState(draft.itemName);
  const [numAdults, setNumAdults] = useState(draft.numAdults);
  const [numChildren, setNumChildren] = useState(draft.numChildren);
  const [numInfants, setNumInfants] = useState(draft.numInfants);
  const [note, setNote] = useState(draft.note);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    if (!category) {
      toast.error('카테고리를 선택해주세요.');
      return;
    }
    onPendingChange(true);
    startTransition(async () => {
      const result = await completeReservationReviewAction({
        applicationId,
        note,
        activityName,
        category,
        itemName,
        numAdults,
        numChildren,
        numInfants,
      });
      onPendingChange(false);
      if (toastReview(result)) onDone();
    });
  };

  const id = (name: string) => `reservation-${name}-${applicationId}`;

  return (
    <>
      <div className="space-y-4">
        {!draft.sheetConfigured && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
            예약 현황 시트가 연결되지 않은 환경입니다. 시트 기록은 대기로 남습니다.
          </p>
        )}

        {/* 보기 전용 — 우리 데이터. 고치려면 원래 자리에서 고친다. */}
        <dl className="bg-muted/40 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md px-3 py-2 text-sm">
          <dt className="text-muted-foreground">이용일</dt>
          <dd>{formatReservationDateTime(draft)}</dd>
          <dt className="text-muted-foreground">이름</dt>
          <dd>{draft.participantName}</dd>
          <dt className="text-muted-foreground">지역</dt>
          <dd>{draft.region}</dd>
          <dt className="text-muted-foreground">신청 인원</dt>
          <dd>
            성인 {draft.appliedAdults} · 소아 {draft.appliedChildren}
          </dd>
        </dl>

        {/* 예약 인원 — 시트·카드에 쓰는 값. 소아로 신청했지만 업장 기준 유아인 경우처럼
            여기서 바로잡는다. 신청 기록(참여자가 낸 값)은 바뀌지 않는다. */}
        <div className="space-y-1.5">
          <Label>예약 인원 *</Label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['adults', '성인', numAdults, setNumAdults, 1],
                ['children', '소아', numChildren, setNumChildren, 0],
                ['infants', '유아', numInfants, setNumInfants, 0],
              ] as const
            ).map(([key, label, value, setValue, min]) => (
              <Select
                key={key}
                value={String(value)}
                onValueChange={(v) => setValue(Number(v))}
                disabled={pending}
              >
                <SelectTrigger id={id(key)} aria-label={label}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from(
                    { length: RESERVATION_HEADCOUNT_MAX - min + 1 },
                    (_, i) => i + min,
                  ).map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {label} {n}명
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ))}
          </div>
          <p className="text-muted-foreground text-xs">
            {numAdults !== draft.appliedAdults ||
            numChildren !== draft.appliedChildren ||
            numInfants > 0
              ? '신청 인원과 다르게 예약합니다. 시트와 메시지에는 이 인원이 들어가고, 신청 기록은 바뀌지 않습니다.'
              : '신청 인원과 같습니다. 소아를 유아로 바꾸는 등 예약 기준이 다르면 여기서 고칩니다.'}
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={id('category')}>카테고리 *</Label>
            <Select
              value={category || undefined}
              onValueChange={(v) => setCategory(v as ReservationSheetCategory)}
              disabled={pending}
            >
              <SelectTrigger id={id('category')}>
                <SelectValue placeholder="선택" />
              </SelectTrigger>
              <SelectContent>
                {RESERVATION_SHEET_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {RESERVATION_SHEET_CATEGORY_LABEL[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={id('activity')}>활동명</Label>
          <Input
            id={id('activity')}
            value={activityName}
            onChange={(e) => setActivityName(e.target.value)}
            maxLength={RESERVATION_ACTIVITY_NAME_MAX_LENGTH}
            placeholder="블로그 닉네임을 읽지 못했습니다. 비워 두면 빈칸으로 들어갑니다."
            disabled={pending}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={id('item')}>품목 *</Label>
          <Input
            id={id('item')}
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            maxLength={RESERVATION_ITEM_NAME_MAX_LENGTH}
            disabled={pending}
          />
        </div>

        {draft.sendsRequest && (
          <div className="space-y-1.5">
            <Label htmlFor={id('note')}>특이사항</Label>
            <Textarea
              id={id('note')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="비워 두면 「없음」으로 들어갑니다. Lark 예약 문서에만 들어갑니다."
              rows={3}
              maxLength={RESERVATION_NOTE_MAX_LENGTH}
              disabled={pending}
            />
          </div>
        )}

        <p className="text-muted-foreground text-xs">
          이용일은 「이용 정보」 탭에서 변경합니다. Lark 예약 문서에는 참여자 연락처와 신청·확정
          추가 질문의 답(첨부 서류 포함)이 함께 기록됩니다. 이메일은 기록하지 않습니다.
        </p>
      </div>

      <DialogFooter>
        <Button variant="outline" disabled={pending} onClick={onClose}>
          취소
        </Button>
        <Button disabled={pending || !itemName.trim() || !category} onClick={submit}>
          {pending ? '처리 중…' : '확인'}
        </Button>
      </DialogFooter>
    </>
  );
}

// 확인을 누르면 무슨 일이 일어나는지 — 경우마다 분명히 쓴다(운영팀 요청).
function describe(d: ReservationReviewDraft): string {
  const sheet = `${SHEET_NAME}에 아래 내용으로 ${d.rereview ? '다시 ' : ''}추가합니다.`;
  const lead = d.rereview ? '취소가 철회된 건을 다시 맡깁니다. ' : '';
  if (d.optedOut) {
    return `${lead}이 캠페인은 「예약 요청 안 함」이라 Lark 예약 문서에는 기록하지 않고, ${sheet}`;
  }
  if (!d.sendsRequest) {
    return `${lead}담당자는 이미 예약 요청을 받은 상태라 Lark 예약 문서에는 다시 기록하지 않고, ${sheet}`;
  }
  if (d.managerMissing || !d.managerLabel) {
    return `${lead}예약 담당자가 지정되지 않아 Lark 예약 문서에는 기록하지 않습니다. ${sheet} 담당자를 지정한 뒤 [다시 보내기]로 기록할 수 있습니다.`;
  }
  return `${lead}확인을 누르면 Lark 예약 문서에 ${d.managerLabel} 님을 담당자로 예약 요청을 기록하고(Base 자동화가 채널에 알림), ${sheet} 지원 상태는 그대로 유지됩니다.`;
}

// 지원자 상세 창의 「예약 요청」 섹션 본문 — Lark 예약 문서에 반영한 요청·변경·취소 기록.
export function ReservationHistoryList({ entries }: { entries: ReservationMessageEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {entries.map((e) => (
        <li key={e.id} className="border-muted border-l-2 pl-2.5 text-sm">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{RESERVATION_MESSAGE_KIND_LABEL[e.kind]}</span>
            <ReservationStatusBadge entry={e} />
            <span className="text-muted-foreground text-xs">
              {formatKstDateTime(e.sentAt ?? e.attemptedAt)}
              {e.managerName && ` · ${e.managerName} 담당`}
              {e.actorName && ` · ${e.actorName}`}
            </span>
          </div>
          {e.kind === 'request' && (
            <p className="text-muted-foreground break-words">특이사항: {e.note || '없음'}</p>
          )}
          {e.status === 'failed' && e.error && (
            <p className="text-xs break-words text-red-600">실패 사유: {e.error}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
