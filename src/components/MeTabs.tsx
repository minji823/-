'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/components/ui/utils';

// 마이페이지 상단 탭 네비. 각 탭은 실제 라우트(/me, /me/profile)라 딥링크·서버
// 렌더·뒤로가기가 자연스럽다. 신청 상세(/me/applications/[id])에는 렌더하지
// 않는다(해당 페이지에서 호출 안 함).
const TABS = [
  { href: '/me', label: '캠페인 현황' },
  { href: '/me/profile', label: '내 정보' },
] as const;

// returnDueCount: 후기 제출이 필요한(리턴 대기) 신청 수 — 마감이 지난 건도 폼이
// 열려 있어 포함된다. >0이면 캠페인 현황 탭에 빨간 카운트 뱃지를 단다.
export function MeTabs({ returnDueCount = 0 }: { returnDueCount?: number }) {
  const pathname = usePathname();
  return (
    <div className="container mx-auto max-w-3xl px-4 pt-8">
      <nav className="flex gap-6 border-b">
        {TABS.map((t) => {
          // '/me'는 정확히 일치할 때만 활성 (그래야 /me/profile에서 둘 다 활성되지 않음).
          const active = t.href === '/me' ? pathname === '/me' : pathname.startsWith(t.href);
          const showBadge = t.href === '/me' && returnDueCount > 0;
          return (
            <Link
              key={t.href}
              href={t.href}
              className={cn(
                '-mb-px flex items-center gap-1.5 border-b-2 px-1 pb-3 text-sm font-medium transition-colors',
                active
                  ? 'border-primary text-foreground'
                  : 'text-muted-foreground hover:text-foreground border-transparent',
              )}
            >
              {t.label}
              {showBadge && (
                <span className="bg-destructive inline-flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-4 font-semibold text-white">
                  {returnDueCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
