'use client';

import {
  Building2,
  ChevronDown,
  ClipboardList,
  ExternalLink,
  GalleryHorizontalEnd,
  Headphones,
  HelpCircle,
  Home,
  Image as ImageIcon,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  MessageCircle,
  User,
  UserCog,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef, type ReactNode } from 'react';

import type { SessionProfile } from '@/lib/auth';
import { CITIES, CITY_LABEL, ROLE_LABEL } from '@/lib/domain';
import type { AdminNotifications } from '@/lib/queries/admin-notifications';

import { AdminNotificationBell } from './AdminNotificationBell';
import { Logo } from './Logo';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from './ui/sheet';
import { cn } from './ui/utils';

type NavIcon = typeof LayoutDashboard;

interface NavLeaf {
  href: string;
  label: string;
  icon: NavIcon;
  // Extra path prefixes that belong to this entry. Needed in both directions:
  // /admin/applications and /admin/applicants are different prefixes but one
  // menu item, and a plain href prefix wouldn't cover them.
  match?: readonly string[];
}

interface NavGroup {
  label: string;
  icon: NavIcon;
  items: NavLeaf[];
}

type NavEntry = NavLeaf | NavGroup;

const isGroup = (entry: NavEntry): entry is NavGroup => 'items' in entry;

// Single source for the admin menu — the desktop bar and the mobile sheet both
// render from this list, so a new screen is one edit, not two.
const ADMIN_NAV: NavEntry[] = [
  {
    label: '대시보드',
    icon: LayoutDashboard,
    items: [
      { href: '/admin/dashboard', label: '요약', icon: LayoutDashboard },
      { href: '/admin/campaigns', label: '캠페인 목록', icon: ClipboardList },
      {
        href: '/admin/applications',
        label: '지원 내역',
        icon: ListChecks,
        match: ['/admin/applications', '/admin/applicants'],
      },
      { href: '/admin/reservation-managers', label: '예약 담당자', icon: UserCog },
    ],
  },
  { href: '/admin/banners', label: '배너', icon: ImageIcon },
  {
    label: '캐러셀',
    icon: GalleryHorizontalEnd,
    // 캐러셀은 메인과 각 도시 목록 페이지에 따로 걸린다 — 편집 화면은 하나지만
    // 범위가 달라 메뉴를 나눈다. CITIES에서 파생시켜 도시가 늘어도 여기가 낡지 않게.
    items: [
      { href: '/admin/carousels', label: '메인', icon: Home },
      ...CITIES.map((city) => ({
        href: `/admin/carousels/${city}`,
        label: CITY_LABEL[city],
        icon: MapPin,
      })),
    ],
  },
  { href: '/admin/brands', label: '입점사', icon: Building2 },
  { href: '/admin/members', label: '회원', icon: Users },
  {
    label: '고객센터',
    icon: Headphones,
    items: [
      { href: '/admin/inquiries', label: '1:1 문의', icon: MessageCircle },
      { href: '/admin/notices', label: '공지사항', icon: Megaphone },
      { href: '/admin/faqs', label: 'FAQ', icon: HelpCircle },
    ],
  },
];

// Prefix match on a path boundary — plain startsWith would light /admin/campaigns
// up for a future /admin/campaigns-archive.
function isLeafActive(leaf: NavLeaf, pathname: string): boolean {
  return (leaf.match ?? [leaf.href]).some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function isEntryActive(entry: NavEntry, pathname: string): boolean {
  return isGroup(entry)
    ? entry.items.some((leaf) => isLeafActive(leaf, pathname))
    : isLeafActive(entry, pathname);
}

// Header + layout chrome for the admin area, mounted under /admin/*.
export function AdminShell({
  children,
  profile,
  notifications,
}: {
  children: ReactNode;
  profile: SessionProfile | null;
  // 운영자(admin)에게만 내려온다 — 입점사 계정은 처리 권한이 없어 알림도 없다.
  notifications: AdminNotifications | null;
}) {
  const pathname = usePathname();
  const logoutFormRef = useRef<HTMLFormElement>(null);

  return (
    <div className="bg-background flex min-h-screen flex-col">
      {/* 드롭다운 로그아웃이 requestSubmit으로 제출하는 숨김 폼. */}
      <form ref={logoutFormRef} action="/admin/auth/logout" method="post" className="hidden" />
      <header className="border-border bg-card/95 supports-[backdrop-filter]:bg-card/75 sticky top-0 z-40 border-b backdrop-blur">
        {/* 1단(유틸): 로고 + 호스트 전환·계정. 메인 사이트(PublicShell)와 같은
            2단 구성 — lg 미만에서는 이 단만 노출하고 GNB는 햄버거(Sheet)로 접는다. */}
        <div className="container mx-auto px-4">
          <div className="flex items-center gap-4 py-3">
            <Logo isAdmin />

            <nav className="ml-auto hidden items-center gap-2 lg:flex">
              {notifications && <AdminNotificationBell data={notifications} />}

              {profile && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    메인 사이트
                  </Link>
                </Button>
              )}

              {profile ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      <User className="mr-2 h-4 w-4" />
                      {profile.name}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel className="font-normal">
                      <div className="text-sm font-medium">{profile.name}</div>
                      <div className="text-muted-foreground text-xs">{profile.email}</div>
                      <div className="text-muted-foreground text-xs">
                        {ROLE_LABEL[profile.role]}
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {/* onSelect(라디스 선택 이벤트)로 폼을 제출 — 닫힘 애니메이션
                        중 버튼 클릭이 씹히던 문제를 피한다. */}
                    <DropdownMenuItem
                      onSelect={() => logoutFormRef.current?.requestSubmit()}
                      className="cursor-pointer"
                    >
                      <LogOut className="mr-2 h-4 w-4" />
                      로그아웃
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </nav>

            {/* 작은 화면(lg 미만): 2단 GNB를 숨기고 햄버거 → Sheet로 모은다.
                단, 호스트 전환(메인 사이트) 버튼은 햄버거에 넣지 않고 바에 상시
                노출한다. */}
            {profile && (
              <div className="ml-auto flex items-center gap-2 lg:hidden">
                {notifications && <AdminNotificationBell data={notifications} />}
                <Button asChild variant="outline" size="sm">
                  <Link href="/">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    메인 사이트
                  </Link>
                </Button>
                <MobileMenu profile={profile} pathname={pathname} />
              </div>
            )}
          </div>
        </div>

        {/* 2단(GNB): 관리 메뉴. 데스크톱 전용 — lg 미만에서는 위 햄버거 메뉴가
            같은 링크를 담는다. 로그인 화면처럼 프로필이 없으면 통째로 감춘다. */}
        {profile && (
          <div className="border-border hidden border-t lg:block">
            <div className="container mx-auto px-4">
              <nav className="flex items-center gap-1 py-2">
                {ADMIN_NAV.map((entry) =>
                  isGroup(entry) ? (
                    <NavDropdown key={entry.label} group={entry} pathname={pathname} />
                  ) : (
                    <Button
                      key={entry.href}
                      asChild
                      variant={isLeafActive(entry, pathname) ? 'default' : 'ghost'}
                      size="sm"
                    >
                      <Link href={entry.href}>
                        <entry.icon className="mr-2 h-4 w-4" />
                        {entry.label}
                      </Link>
                    </Button>
                  ),
                )}
              </nav>
            </div>
          </div>
        )}
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}

function NavDropdown({ group, pathname }: { group: NavGroup; pathname: string }) {
  const active = isEntryActive(group, pathname);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={active ? 'default' : 'ghost'} size="sm" className="group">
          <group.icon className="mr-2 h-4 w-4" />
          {group.label}
          <ChevronDown className="h-4 w-4 transition-transform duration-300 group-data-[state=open]:rotate-180" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {group.items.map((leaf) => (
          <DropdownMenuItem key={leaf.href} asChild>
            <Link href={leaf.href}>
              <leaf.icon className="mr-2 h-4 w-4" />
              {leaf.label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// 작은 화면(lg 미만) 전용 햄버거 메뉴. 데스크톱 헤더 링크를 세로 목록으로 모아
// Sheet(우측 드로어)에 담는다. 링크는 SheetClose로 감싸 클릭 시 자동으로 닫힌다.
function MobileMenu({ profile, pathname }: { profile: SessionProfile; pathname: string }) {
  const item = (leaf: NavLeaf) => (
    <SheetClose asChild key={leaf.href}>
      <Link
        href={leaf.href}
        className={cn(
          'flex items-center gap-2 rounded-md px-2 py-2 text-sm',
          isLeafActive(leaf, pathname) ? 'bg-accent font-medium' : 'hover:bg-accent',
        )}
      >
        <leaf.icon className="h-4 w-4" />
        {leaf.label}
      </Link>
    </SheetClose>
  );

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="메뉴 열기">
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-[280px] gap-0 p-0">
        <SheetHeader className="border-b">
          <SheetTitle>관리자 메뉴</SheetTitle>
        </SheetHeader>
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-3">
          {ADMIN_NAV.map((entry) =>
            isGroup(entry) ? (
              <div key={entry.label} className="contents">
                <p className="text-muted-foreground px-2 pt-3 pb-1 text-xs font-medium">
                  {entry.label}
                </p>
                {entry.items.map(item)}
              </div>
            ) : (
              item(entry)
            ),
          )}

          <div className="mt-3 border-t pt-3">
            <div className="px-2 pb-2">
              <div className="text-sm font-medium">{profile.name}</div>
              <div className="text-muted-foreground text-xs">{profile.email}</div>
            </div>
            <form action="/admin/auth/logout" method="post">
              <button
                type="submit"
                className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm"
              >
                <LogOut className="h-4 w-4" />
                로그아웃
              </button>
            </form>
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
