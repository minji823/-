'use client';

import { Clock } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { ReturnReminder } from '@/lib/queries/me';

// 세션당 1회만 — 같은 탭 세션에서 페이지를 옮겨다닐 때 매번 뜨지 않도록 한다.
// 새 로그인(새 탭/세션)에서는 다시 노출된다.
const SESSION_KEY = 'returnReminderShown';

// 로그인 직후(인플루언서) 마감이 임박한 후기 제출 건이 있으면 한 번 띄우는 모달.
// 임박 필터는 서버에서 끝내고 여기엔 보여줄 항목만 넘어온다.
//
// **마감이 지난 건도 섞여 온다** — 제출 폼이 계속 열려 있으므로 재촉 대상이다.
// 그런 건이 하나라도 있으면 제목·설명을 「기한이 지난」 쪽으로 바꾼다: 지난 건을
// "곧 마감됩니다"로 안내하면 아직 여유가 있는 것처럼 읽힌다.
export function ReturnReminderModal({ reminders }: { reminders: ReturnReminder[] }) {
  const [open, setOpen] = useState(false);
  const hasOverdue = reminders.some((r) => r.overdue);

  useEffect(() => {
    if (reminders.length === 0) return;
    if (sessionStorage.getItem(SESSION_KEY)) return;
    sessionStorage.setItem(SESSION_KEY, '1');
    setOpen(true);
  }, [reminders.length]);

  if (reminders.length === 0) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="text-destructive h-5 w-5" />
            {hasOverdue ? '후기 제출 기한이 지났습니다' : '후기 제출 마감이 임박했습니다'}
          </DialogTitle>
          <DialogDescription>
            {hasOverdue
              ? '아래 캠페인의 콘텐츠 등록 마감일이 지났습니다. 지금도 제출할 수 있으니 최대한 빨리 제출해주세요 — 늦은 제출은 검수 시 확인됩니다.'
              : '아래 캠페인의 콘텐츠 등록기간이 곧 마감됩니다. 기한 내에 후기를 제출해주세요.'}
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-2">
          {reminders.map((r) => (
            <li key={r.applicationId}>
              <Link
                href={`/me/applications/${r.applicationId}`}
                onClick={() => setOpen(false)}
                className="hover:bg-muted flex items-center justify-between gap-3 rounded-md border p-3 text-sm"
              >
                <span className="min-w-0 flex-1 truncate font-medium">{r.campaignTitle}</span>
                <span className="text-destructive shrink-0 font-semibold">
                  {r.daysLeft < 0
                    ? `${-r.daysLeft}일 지남`
                    : r.daysLeft === 0
                      ? '오늘 마감'
                      : `${r.daysLeft}일 남음`}
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            나중에
          </Button>
          <Button asChild>
            <Link href="/me" onClick={() => setOpen(false)}>
              마이페이지로
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
