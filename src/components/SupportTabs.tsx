'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/components/ui/utils';

// 고객센터 상단 탭 네비. 진입 후 헤더 드롭다운을 다시 열지 않고 1:1 문의 /
// 공지사항 / FAQ 사이를 바로 이동. 각 탭은 실제 라우트. 상세 페이지
// (/support/*/[id])에는 렌더하지 않는다(해당 페이지에서 호출 안 함).
// 세 페이지 콘텐츠는 모두 max-w-4xl로 통일 — 탭/콘텐츠 폭이 달라 탭 전환 시
// 레이아웃이 출렁이지 않도록 탭 바도 동일 폭 고정.
const TABS = [
  { href: '/support/inquiry', labelKey: 'nav.inquiry' },
  { href: '/support/notices', labelKey: 'nav.notice' },
  { href: '/support/faq', labelKey: 'support.faq.badge' },
] as const;

export function SupportTabs() {
  const t = useTranslations();
  const pathname = usePathname();
  return (
    <div className="container mx-auto max-w-4xl px-4 pt-8">
      <nav className="flex gap-6 border-b">
        {TABS.map((tab) => {
          const active = pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                '-mb-px border-b-2 px-1 pb-3 text-sm font-medium transition-colors',
                active
                  ? 'border-primary text-foreground'
                  : 'text-muted-foreground hover:text-foreground border-transparent',
              )}
            >
              {t(tab.labelKey)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
