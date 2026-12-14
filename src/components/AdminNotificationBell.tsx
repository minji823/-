'use client';

import { Bell, Undo2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import { toast } from 'sonner';

import {
  ackNotificationAction,
  unackNotificationAction,
  type AdminNotificationKind,
} from '@/lib/actions/admin-notification-ack';
import {
  APPLICATION_STATUS_LABEL,
  applicationFieldConfig,
  INQUIRY_CATEGORY_LABEL,
} from '@/lib/domain';
import { ddayLabel } from '@/lib/kst';
import type { AdminNotificationItem, AdminNotifications } from '@/lib/queries/admin-notifications';

import { ChangeRequestReviewDialog, type ChangeRequestTarget } from './ChangeRequestReviewDialog';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { cn } from './ui/utils';

// 헤더 알림. 운영자가 손대야 하는 것을 한 자리에 모은다 — 확정 이후 취소·일정 변경
// 요청·1:1 문의. 리턴 검수는 2026-11-03에 뺐다(getAdminNotifications 참고).
//
// **종류를 나누지 않고 한 줄기로 쌓는다**(2026-09-18). 종류별 섹션은 넷이 되자
// 각각 몇 건씩만 보이고 섹션 안팎 스크롤이 겹쳐 읽기 어려웠다. 줄 앞에 종류 라벨을
// 달면 섞여도 무엇인지 바로 읽히고, 스크롤은 하나뿐이다.
//
// **클릭 동작이 줄마다 갈린다.** 아직 처리가 남은 일정 변경 요청만 그 자리에서 검토
// 창을 연다(알림에 검토에 필요한 값이 다 들어 있다). 나머지는 본문·제출물·모집
// 현황을 직접 봐야 하므로 상세로 보내고, 그 건이 열린 채로 도착하도록 application
// 파라미터를 싣는다 — 목록까지만 데려다 주면 찾는 일이 다시 남는다.
//
// **줄 오른쪽 X(목록에서 제거)가 목록에서 빠지는 유일한 조건이다.** 답변·승인을
// 끝내도 줄은 남고 결과 라벨이 붙은 채 「확인 대기」가 된다. 제거는 🔔에만 작용하고
// 목록 화면의 필터는 보지 않는다 — 잘못 치운 일감이 영영 사라지지 않게 하는 안전망이다.
export function AdminNotificationBell({ data }: { data: AdminNotifications }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<ChangeRequestTarget | null>(null);
  // 제거한 항목은 **이 팝오버가 열려 있는 동안** 접힌 줄로 남는다. 즉시
  // 사라지게 하면 잘못 눌렀다는 것을 알아채는 바로 그 순간에 되돌릴 방법이 없다.
  // 팝오버를 닫으면 이 상태가 버려지고, 다음에 열 때는 서버가 이미 뺀 목록을 준다.
  //
  // 값은 **그 줄이 미처리였는지**다 — 뱃지가 빨간 숫자(미처리)와 점(확인 대기)으로
  // 갈려 있어, 어느 쪽에서 빼야 하는지 알아야 한다.
  //
  // useOptimistic을 쓰지 않는다 — 그 상태는 트랜지션이 끝나면 되감기고,
  // router.refresh()의 RSC 응답이 도착하는 시점과 경합해 항목이 한 프레임 깜빡인다.
  const [acked, setAcked] = useState<Map<string, boolean>>(new Map());

  // 접힌 항목은 뱃지에서도 즉시 빠져야 한다 — 숫자만 그대로면 "치웠는데 왜 남아
  // 있지?"가 된다. 치운 줄이 미처리였으면 빨간 숫자에서, 확인 대기였으면 점 쪽에서 뺀다.
  const ackedValues = [...acked.values()];
  const fresh = Math.max(0, data.fresh - ackedValues.filter(Boolean).length);
  const inProgress = Math.max(0, data.inProgress - ackedValues.filter((v) => !v).length);

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          // 닫을 때 접힌 줄을 버린다 — 다시 열면 서버가 이미 뺀 목록을 준다.
          if (!next) setAcked(new Map());
        }}
      >
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={bellLabel(fresh, inProgress)}
          >
            <Bell className="h-5 w-5" />
            {/* 숫자는 **아직 처리가 남은 것**만 센다. 처리는 끝났고 치우기만 남은 건은
                숫자 없이 점으로 — 새 일감이 아닌데 숫자가 붙어 있으면 매번 열어보게 된다. */}
            {fresh > 0 ? (
              <span className="bg-destructive text-destructive-foreground absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-semibold tabular-nums">
                {fresh > 99 ? '99+' : fresh}
              </span>
            ) : inProgress > 0 ? (
              <span className="absolute top-0.5 right-0.5 size-2 rounded-full bg-amber-500" />
            ) : null}
          </Button>
        </PopoverTrigger>

        <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)] p-0">
          <div className="bg-muted/40 flex items-baseline gap-2 border-b px-3 py-2">
            <h3 className="text-sm font-semibold">알림</h3>
            <p className="text-muted-foreground ml-auto text-xs">
              미처리 <span className="tabular-nums">{fresh}건</span>
              {inProgress > 0 && (
                <>
                  {' '}
                  · 확인 대기 <span className="tabular-nums">{inProgress}건</span>
                </>
              )}
            </p>
          </div>

          {data.items.length === 0 ? (
            <p className="text-muted-foreground px-3 py-8 text-center text-sm">
              처리할 알림이 없습니다.
            </p>
          ) : (
            // **스크롤은 이것 하나뿐이다.** 종류별 스크롤을 없앤 이유가 이것이다.
            <ul className="max-h-[70dvh] divide-y overflow-y-auto">
              {data.items.map((item) => (
                <NotificationRow
                  key={`${item.kind}:${refIdOf(item)}`}
                  item={item}
                  acked={acked}
                  setAcked={setAcked}
                  onDone={() => router.refresh()}
                  onNavigate={() => setOpen(false)}
                  onReview={(t) => {
                    setOpen(false);
                    setTarget(t);
                  }}
                />
              ))}
            </ul>
          )}

          {/* 제거는 🔔에만 작용하므로, 치운 일감을 다시 찾을 곳이 필요하다.
              종류별 섹션이 사라지면서 갈 곳을 잃은 「전체보기」를 여기 모은다. */}
          <div className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 border-t px-3 py-2 text-xs">
            {data.hidden > 0 && (
              <span className="text-foreground w-full font-medium">
                이 밖에 {data.hidden}건이 더 있습니다 — 목록에서 처리하세요.
              </span>
            )}
            <MoreLink
              href="/admin/applications?cancel=post_confirm"
              onNavigate={() => setOpen(false)}
            >
              확정 이후 취소
            </MoreLink>
            <MoreLink href="/admin/applications?change=pending" onNavigate={() => setOpen(false)}>
              일정 변경 요청
            </MoreLink>
            <MoreLink href="/admin/inquiries" onNavigate={() => setOpen(false)}>
              1:1 문의
            </MoreLink>
          </div>
        </PopoverContent>
      </Popover>

      <ChangeRequestReviewDialog
        target={target}
        onClose={() => setTarget(null)}
        onProcessed={() => {
          setTarget(null);
          // 뱃지 숫자와 현재 보고 있는 목록이 함께 다시 계산되어야 한다.
          router.refresh();
        }}
      />
    </>
  );
}

function MoreLink({
  href,
  onNavigate,
  children,
}: {
  href: string;
  onNavigate: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="hover:text-foreground underline-offset-2 hover:underline"
      onClick={onNavigate}
    >
      {children}
    </Link>
  );
}

// 종류 라벨. 한 줄기로 섞이므로 **줄 앞에 이것이 없으면 무엇에 대한 알림인지
// 알 수 없다.** 색은 화면 다른 곳의 신호와 이어 붙인다 — 취소는 상태 뱃지의
// destructive, 일정 변경은 목록 필터 칩의 호박색.
const KIND_LABEL: Record<AdminNotificationKind, { text: string; className: string }> = {
  confirmed_cancel: { text: '취소', className: 'bg-destructive/10 text-destructive' },
  schedule_change: { text: '일정 변경', className: 'bg-amber-500/10 text-amber-700' },
  inquiry: { text: '문의', className: 'bg-muted text-muted-foreground' },
};

// 한 줄 + 제거 버튼. 행 본문이 이미 클릭 대상(검토 창 열기 / 딥링크 이동)이라
// **버튼을 그 안에 넣을 수 없다** — button 안의 button은 무효고, a 안의 버튼은 활성화
// 동작이 충돌한다. 그래서 행을 «본문 | 제거» 두 형제로 가른다.
function NotificationRow({
  item,
  acked,
  setAcked,
  onDone,
  onNavigate,
  onReview,
}: {
  item: AdminNotificationItem;
  acked: Map<string, boolean>;
  setAcked: (next: Map<string, boolean>) => void;
  onDone: () => void;
  onNavigate: () => void;
  onReview: (target: ChangeRequestTarget) => void;
}) {
  const [pending, startTransition] = useTransition();
  const kind = item.kind;
  const refId = refIdOf(item);
  const label = nameOf(item);
  const itemOpen = item.kind === 'confirmed_cancel' ? true : item.open;
  const key = `${kind}:${refId}`;
  const isAcked = acked.has(key);

  const mutate = (next: boolean) => {
    const updated = new Map(acked);
    if (next) updated.set(key, itemOpen);
    else updated.delete(key);
    setAcked(updated);

    startTransition(async () => {
      const action = next ? ackNotificationAction : unackNotificationAction;
      const res = await action({ kind, refId });
      if (!res.ok) {
        // 실패하면 화면을 되돌린다 — 치운 줄 알았는데 남아 있는 것보다,
        // 안 치워졌다는 사실이 바로 보이는 편이 낫다.
        const rollback = new Map(acked);
        if (next) rollback.delete(key);
        else rollback.set(key, itemOpen);
        setAcked(rollback);
        toast.error(res.error);
        return;
      }
      onDone();
    });
  };

  if (isAcked) {
    return (
      <li className="text-muted-foreground flex items-center gap-2 px-3 py-2 text-xs">
        <X className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{label} · 목록에서 제거됨</span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-6 shrink-0 px-2 text-xs"
          disabled={pending}
          onClick={() => mutate(false)}
        >
          <Undo2 className="mr-1 h-3 w-3" />
          되돌리기
        </Button>
      </li>
    );
  }

  const body = <RowBody item={item} />;

  // 처리가 남은 일정 변경 요청만 그 자리에서 검토 창을 연다. 승인·거절된 요청은
  // 열어도 할 것이 없어 그 건의 「이용 정보」 탭(변경 이력이 있는 곳)으로 보낸다.
  const reviewable = item.kind === 'schedule_change' && item.open;

  return (
    <li className="flex items-start">
      {reviewable ? (
        <button
          type="button"
          className="hover:bg-accent min-w-0 flex-1 space-y-1 px-3 py-2.5 text-left"
          onClick={() => onReview(toReviewTarget(item))}
        >
          {body}
        </button>
      ) : (
        <Link
          href={hrefOf(item)}
          className="hover:bg-accent min-w-0 flex-1 space-y-1 px-3 py-2.5"
          onClick={onNavigate}
        >
          {body}
        </Link>
      )}
      {/* 호버 시에만 보이게 하지 않는다 — 터치 기기에서 닿을 수 없고, 이 버튼이
          목록에서의 유일한 퇴장 경로다. */}
      <Button
        variant="ghost"
        size="icon"
        className="mt-2 mr-1 size-8 shrink-0"
        aria-label={`${label} 알림 목록에서 제거`}
        title="목록에서 제거"
        disabled={pending}
        aria-busy={pending}
        onClick={() => mutate(true)}
      >
        <X className="h-4 w-4" />
      </Button>
    </li>
  );
}

function RowBody({ item }: { item: AdminNotificationItem }) {
  const itemOpen = item.kind === 'confirmed_cancel' ? true : item.open;
  const outcome = outcomeOf(item);

  return (
    <>
      <div className="flex items-center gap-1.5">
        <span
          className={cn(
            'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
            KIND_LABEL[item.kind].className,
          )}
        >
          {KIND_LABEL[item.kind].text}
        </span>
        {itemOpen && <span className="size-1.5 shrink-0 rounded-full bg-amber-500" />}
        <span className={cn('truncate text-sm', itemOpen && 'font-semibold')} title={nameOf(item)}>
          {nameOf(item)}
        </span>
        {outcome && (
          <span className="bg-muted text-muted-foreground shrink-0 rounded px-1.5 py-0.5 text-[10px]">
            {outcome}
          </span>
        )}
        <span className="text-muted-foreground ml-auto shrink-0 text-xs">{item.elapsed}</span>
      </div>
      <RowDetail item={item} />
    </>
  );
}

// 종류마다 운영자가 판단에 쓰는 값이 다르다 — 취소는 자리를 채울 시간(D-day),
// 일정 변경은 어느 날짜로 옮기는지, 문의는 분류다.
function RowDetail({ item }: { item: AdminNotificationItem }) {
  switch (item.kind) {
    case 'confirmed_cancel':
      return (
        <>
          <p className="text-muted-foreground truncate text-xs" title={item.campaignTitle}>
            {item.campaignTitle}
          </p>
          <p className="text-xs tabular-nums">
            {applicationFieldConfig(item.campaignType).visitDateShortLabel} {item.visitDate}
            {/* 확인완료 전까지 줄이 남으므로 **떠 있는 동안 이용일이 지나갈 수 있다** —
                `D-{-2}`가 `D--2`로 찍히지 않도록 반드시 라벨 함수를 거친다. */}
            <span className="text-destructive font-medium">
              {' '}
              · {ddayLabel(item.daysUntilVisit)}
            </span>
            {item.previousStatus && (
              <span className="text-muted-foreground">
                {' '}
                · {APPLICATION_STATUS_LABEL[item.previousStatus]}에서 취소
              </span>
            )}
          </p>
          {item.reason && (
            <p className="text-muted-foreground truncate text-xs" title={item.reason}>
              사유: {item.reason}
            </p>
          )}
        </>
      );
    case 'schedule_change':
      return (
        <>
          <p className="text-muted-foreground truncate text-xs" title={item.campaignTitle}>
            {item.campaignTitle}
          </p>
          <p className="text-xs tabular-nums">
            {item.currentVisitDate} → <span className="font-medium">{item.requestedVisitDate}</span>
          </p>
        </>
      );
    case 'inquiry':
      return (
        <>
          <p className="truncate text-xs" title={item.title}>
            {item.title}
          </p>
          <p className="text-muted-foreground text-xs">
            {INQUIRY_CATEGORY_LABEL[item.category]}
            {item.linked && ' · 지원내역 연결'}
          </p>
        </>
      );
  }
}

// ── 종류별 파생값 ───────────────────────────────────────────────────────────

// 제거 표시(ackedAt)가 찍힐 대상. 종류마다 축이 다르다 — 취소·일정 변경은 변경 이력 행,
// 문의는 문의 행.
function refIdOf(item: AdminNotificationItem): string {
  switch (item.kind) {
    case 'confirmed_cancel':
    case 'schedule_change':
      return item.changeId;
    case 'inquiry':
      return item.id;
  }
}

function nameOf(item: AdminNotificationItem): string {
  return item.kind === 'inquiry' ? item.authorName : item.applicantName;
}

// 처리가 끝난 줄에 붙는 결과 라벨. 이게 있으면 **치우기만 남은 줄**이라는 뜻이다.
// 문의는 결과가 한 가지뿐이라(답변 또는 완료처리 — 사용자에게는 둘 다 「답변 완료」)
// 쿼리에서 내리지 않고 여기서 만든다.
function outcomeOf(item: AdminNotificationItem): string | null {
  switch (item.kind) {
    case 'confirmed_cancel':
      return null;
    case 'inquiry':
      return item.open ? null : '답변 완료';
    default:
      return item.outcome;
  }
}

function hrefOf(item: AdminNotificationItem): string {
  switch (item.kind) {
    // 끝난 건에서 「취소 철회」가 있는 탭이고 변경 이력도 거기서 이어진다.
    case 'confirmed_cancel':
      return `/admin/applications?application=${item.applicationId}&tab=application`;
    case 'schedule_change':
      return `/admin/applications?application=${item.applicationId}&tab=schedule`;
    case 'inquiry':
      return `/admin/inquiries/${item.id}`;
  }
}

function bellLabel(fresh: number, inProgress: number): string {
  if (fresh > 0) return `처리하지 않은 알림 ${fresh}건`;
  if (inProgress > 0) return `확인 대기 중인 알림 ${inProgress}건`;
  return '알림';
}

function toReviewTarget(
  item: Extract<AdminNotificationItem, { kind: 'schedule_change' }>,
): ChangeRequestTarget {
  return {
    applicantName: item.applicantName,
    campaignTitle: item.campaignTitle,
    collectsApplicantTime: item.collectsApplicantTime,
    visitWindow: item.visitWindow,
    status: item.applicationStatus,
    campaignType: item.campaignType,
    currentVisitDate: item.currentVisitDate,
    currentApplicantTime: item.currentApplicantTime,
    request: {
      id: item.changeId,
      requestedVisitDate: item.requestedVisitDate,
      requestedApplicantTime: item.requestedApplicantTime,
      reason: item.reason,
      requestedAt: item.requestedAt,
      reviewed: item.reviewed,
    },
  };
}
