'use client';

import {
  Briefcase,
  ChevronDown,
  ClipboardList,
  Headphones,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  MessageCircle,
  Search,
  User,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, useRef, type ReactNode } from 'react';

import { campaignTypeIcons } from '@/components/CampaignBadges';
import type { SessionProfile } from '@/lib/auth';
import { CAMPAIGN_TYPE_PATH, CAMPAIGN_TYPES, CITIES } from '@/lib/domain';

import { FaqGuideWidget } from './FaqGuideWidget';
import { GnbSearch } from './GnbSearch';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Logo } from './Logo';
import { PublicFooter } from './PublicFooter';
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

// 헤더는 스크롤하면 뒤 콘텐츠가 비치는 반투명 면(bg-card/75 + backdrop-blur)이 된다.
// 그런데 outline 버튼의 기본 배경은 불투명한 bg-background(라이트에서 순백)라,
// 혼자 흰 블록처럼 떠 보인다. 배경을 비워 헤더의 반투명 면을 그대로 통과시키고
// 테두리만 남긴다 — 헤더가 비치는 만큼 버튼도 같이 비친다.
const HEADER_OUTLINE_BUTTON = 'bg-transparent dark:bg-transparent';

// Header + layout chrome for the public host.
// Admin host has its own shell in components/AdminShell.tsx.
export function PublicShell({
  children,
  profile,
  faqGuideEnabled,
}: {
  children: ReactNode;
  profile: SessionProfile | null;
  // 어드민 FAQ 관리의 「이용 안내 위젯」 노출 토글(SiteSetting).
  faqGuideEnabled: boolean;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  const logoutFormRef = useRef<HTMLFormElement>(null);
  const isBrandPath = pathname.startsWith('/brand');
  const isMePath = pathname.startsWith('/me');
  const isCitiesPath = pathname.startsWith('/cities');
  const isSupportPath = pathname.startsWith('/support');
  // 관리자에게는 고객센터 메뉴를 숨긴다 — 문의·공지·FAQ를 받아 쓰는 쪽이지
  // 이용하는 쪽이 아니고, 어드민 셸에 운영용 고객센터 메뉴가 따로 있다.
  const isAdmin = profile?.role === 'admin';
  // 「캠페인 허브 이용 안내」 위젯은 메인페이지에서만 보인다(운영 결정). 다른 화면으로
  // 가면 언마운트되므로, 다시 들어오면 X로 닫았던 안내 말풍선도 또 보인다.
  // 어드민에서 숨겨도 관리자에게는 보인다 — 켜기 전에 내용을 확인하는 미리보기.
  const showFaqGuide = pathname === '/' && (faqGuideEnabled || isAdmin);

  // overflow-x-clip: 어떤 페이지든 자식이 실수로 viewport보다 넓어도 페이지 가로
  // 스크롤을 막는 전역 가드. clip이라 sticky 헤더(overflow-y에 영향 없음)는 그대로
  // 동작한다(overflow-x-hidden은 sticky를 깨뜨릴 수 있음).
  return (
    <div className="bg-background flex min-h-dvh flex-col overflow-x-clip">
      {/* 드롭다운 로그아웃이 requestSubmit으로 제출하는 숨김 폼. */}
      <form ref={logoutFormRef} action="/auth/logout" method="post" className="hidden" />
      <header className="border-border bg-card/95 supports-[backdrop-filter]:bg-card/75 sticky top-0 z-40 border-b backdrop-blur">
        {/* 1단(유틸): 로고 + 인증·포털·고객센터·언어. lg 미만에서는 이 단만
            노출하고 GNB는 햄버거(Sheet)로 접는다. */}
        <div className="container mx-auto px-4">
          <div className="flex items-center gap-4 py-3">
            <Logo />

            <nav className="ml-auto hidden items-center gap-2 lg:flex">
              {profile?.role === 'influencer' && (
                <Button
                  asChild
                  variant={isMePath ? 'default' : 'outline'}
                  size="sm"
                  className={isMePath ? undefined : HEADER_OUTLINE_BUTTON}
                >
                  <Link href="/me">
                    <ClipboardList className="mr-2 h-4 w-4" />
                    {t('nav.myPage')}
                  </Link>
                </Button>
              )}

              {profile?.role === 'admin' && (
                <Button asChild variant="outline" size="sm" className={HEADER_OUTLINE_BUTTON}>
                  <Link href="/admin/dashboard">
                    <LayoutDashboard className="mr-2 h-4 w-4" />
                    {t('nav.adminDashboard')}
                  </Link>
                </Button>
              )}

              {profile?.role === 'brand' && (
                <Button
                  asChild
                  variant={isBrandPath ? 'default' : 'outline'}
                  size="sm"
                  className={isBrandPath ? undefined : HEADER_OUTLINE_BUTTON}
                >
                  <Link href="/brand">
                    <Briefcase className="mr-2 h-4 w-4" />
                    {t('nav.brandPortal')}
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
                        {t(`enums.role.${profile.role}`)}
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {/* onSelect로 폼 제출 — 닫힘 애니메이션 중 클릭 씹힘 방지. */}
                    <DropdownMenuItem
                      onSelect={() => logoutFormRef.current?.requestSubmit()}
                      className="cursor-pointer"
                    >
                      <LogOut className="mr-2 h-4 w-4" />
                      {t('common.logout')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <>
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/login">{t('common.login')}</Link>
                  </Button>
                  <Button asChild size="sm">
                    <Link href="/login">데모 체험하기</Link>
                  </Button>
                </>
              )}

              {showFaqGuide && <FaqGuideWidget variant="desktop" />}

              {!isAdmin && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant={isSupportPath ? 'default' : 'ghost'}
                      size="sm"
                      className="group"
                    >
                      <Headphones className="mr-2 h-4 w-4" />
                      {t('nav.customerCenter')}
                      <ChevronDown className="h-4 w-4 transition-transform duration-300 group-data-[state=open]:rotate-180" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <Link href="/support/inquiry">
                        <MessageCircle className="mr-2 h-4 w-4" />
                        {t('nav.inquiry')}
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/support/notices">
                        <Megaphone className="mr-2 h-4 w-4" />
                        {t('nav.notice')}
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/support/faq">
                        <HelpCircle className="mr-2 h-4 w-4" />
                        {t('nav.faq')}
                      </Link>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              <LanguageSwitcher />
            </nav>

            {/* 작은 화면(lg 미만): GNB(2단)를 숨기고 햄버거 → Sheet로 모음.
                단, 호스트 전환(어드민 대시보드) 버튼은 햄버거에 넣지 않고 바에
                상시 노출한다. */}
            <div className="ml-auto flex items-center gap-2 lg:hidden">
              {profile?.role === 'admin' && (
                <Button asChild variant="outline" size="sm" className={HEADER_OUTLINE_BUTTON}>
                  <Link href="/admin/dashboard">
                    <LayoutDashboard className="mr-2 h-4 w-4" />
                    {t('nav.adminDashboard')}
                  </Link>
                </Button>
              )}
              {showFaqGuide && <FaqGuideWidget variant="mobile" />}
              <MobileMenu profile={profile} pathname={pathname} />
            </div>
          </div>
        </div>

        {/* 2단(GNB): 지역·캠페인 타입 네비 + 우측 검색. 데스크톱 전용 —
            lg 미만에서는 위 햄버거 메뉴가 동일 링크를 담는다. */}
        <div className="border-border hidden border-t lg:block">
          <div className="container mx-auto px-4">
            <div className="flex items-center gap-1 py-2">
              <nav className="flex items-center gap-1">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant={isCitiesPath ? 'default' : 'ghost'}
                      size="sm"
                      className="group"
                    >
                      <MapPin className="mr-2 h-4 w-4" />
                      {t('common.vietnam')}
                      <ChevronDown className="h-4 w-4 transition-transform duration-300 group-data-[state=open]:rotate-180" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {CITIES.map((city) => (
                      <DropdownMenuItem key={city} asChild>
                        <Link href={`/cities/${city}`}>{t(`enums.city.${city}`)}</Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                {CAMPAIGN_TYPES.map((type) => {
                  const Icon = campaignTypeIcons[type];
                  const path = CAMPAIGN_TYPE_PATH[type];
                  const isActive = pathname === path;
                  return (
                    <Fragment key={type}>
                      {/* PRO는 나머지 타입과 성격이 달라(상위 인플루언서 전용
                          고단가) 배열 맨 뒤에 두고 세로 구분선으로 떼어 놓는다. */}
                      {type === 'pro' && <span aria-hidden className="bg-border mx-2 h-4 w-px" />}
                      <Button
                        asChild
                        variant={isActive ? 'default' : 'ghost'}
                        size="sm"
                        // 별빛 반짝임은 PRO에만 (styles/index.css). 이 클래스는
                        // 별을 띄울 기준(position: relative)만 잡는다.
                        className={type === 'pro' ? 'pro-sparkles' : undefined}
                      >
                        <Link href={path}>
                          {Icon && <Icon className="mr-2 h-4 w-4" />}
                          {t(`enums.campaignType.${type}`)}
                          {type === 'pro' && <ProSparkles />}
                        </Link>
                      </Button>
                    </Fragment>
                  );
                })}
              </nav>

              <div className="ml-auto">
                <GnbSearch />
              </div>
            </div>
          </div>
        </div>
      </header>
      {/* flex-1 grows to fill the min-h-dvh container after the (variable-
          height) header + footer, so the footer sits at the fold on short
          pages without hardcoding the header height — which now varies (1-tier
          on mobile, 2-tier on desktop). */}
      <main className="flex-1">{children}</main>
      <PublicFooter />
    </div>
  );
}

// 작은 화면(lg 미만) 전용 햄버거 메뉴. 데스크톱 헤더의 모든 링크를 세로 목록으로
// 모아 Sheet(우측 드로어)에 담는다. 링크는 SheetClose로 감싸 클릭 시 자동으로
// 닫힌다.
function MobileMenu({ profile, pathname }: { profile: SessionProfile | null; pathname: string }) {
  const t = useTranslations();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('common.openMenu')}>
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-[280px] gap-0 p-0">
        <SheetHeader className="border-b">
          <SheetTitle>{t('common.menu')}</SheetTitle>
        </SheetHeader>
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-3">
          <MobileLink href="/search" active={pathname.startsWith('/search')}>
            <Search className="h-4 w-4" />
            {t('nav.search')}
          </MobileLink>

          <MobileSectionLabel>{t('nav.regionSection')}</MobileSectionLabel>
          {CITIES.map((city) => (
            <MobileLink key={city} href={`/cities/${city}`} active={pathname === `/cities/${city}`}>
              <MapPin className="h-4 w-4" />
              {t(`enums.city.${city}`)}
            </MobileLink>
          ))}

          <MobileSectionLabel>{t('nav.campaignSection')}</MobileSectionLabel>
          {CAMPAIGN_TYPES.map((type) => {
            const Icon = campaignTypeIcons[type];
            const path = CAMPAIGN_TYPE_PATH[type];
            return (
              <Fragment key={type}>
                {/* 데스크톱 GNB의 세로 구분선과 같은 의도 — 세로 목록이라 가로선. */}
                {type === 'pro' && <span aria-hidden className="bg-border my-1 h-px w-full" />}
                <MobileLink
                  href={path}
                  active={pathname === path}
                  className={type === 'pro' ? 'pro-sparkles' : undefined}
                >
                  {Icon && <Icon className="h-4 w-4" />}
                  {t(`enums.campaignType.${type}`)}
                  {type === 'pro' && <ProSparkles />}
                </MobileLink>
              </Fragment>
            );
          })}

          {profile?.role === 'influencer' && (
            <MobileLink href="/me" active={pathname.startsWith('/me')}>
              <ClipboardList className="h-4 w-4" />
              {t('nav.myPage')}
            </MobileLink>
          )}
          {profile?.role === 'brand' && (
            <MobileLink href="/brand" active={pathname.startsWith('/brand')}>
              <Briefcase className="h-4 w-4" />
              {t('nav.brandPortal')}
            </MobileLink>
          )}

          {/* 데스크톱 헤더와 같은 기준 — 관리자에게는 고객센터를 통째로 감춘다. */}
          {profile?.role !== 'admin' && (
            <>
              <MobileSectionLabel>{t('nav.customerCenter')}</MobileSectionLabel>
              <MobileLink href="/support/inquiry">
                <MessageCircle className="h-4 w-4" />
                {t('nav.inquiry')}
              </MobileLink>
              <MobileLink href="/support/notices">
                <Megaphone className="h-4 w-4" />
                {t('nav.notice')}
              </MobileLink>
              <MobileLink href="/support/faq">
                <HelpCircle className="h-4 w-4" />
                {t('nav.faq')}
              </MobileLink>
            </>
          )}

          <div className="mt-3 border-t pt-3">
            {profile ? (
              <>
                <div className="px-2 pb-2">
                  <div className="text-sm font-medium">{profile.name}</div>
                  <div className="text-muted-foreground text-xs">{profile.email}</div>
                </div>
                {/* 로그아웃은 form POST — 이동하며 Sheet도 언마운트되므로
                    SheetClose로 감싸지 않는다. */}
                <form action="/auth/logout" method="post">
                  <button
                    type="submit"
                    className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm"
                  >
                    <LogOut className="h-4 w-4" />
                    {t('common.logout')}
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-col gap-2">
                <SheetClose asChild>
                  <Button asChild variant="outline" className="w-full">
                    <Link href="/login">{t('common.login')}</Link>
                  </Button>
                </SheetClose>
                <SheetClose asChild>
                  <Button asChild className="w-full">
                    <Link href="/login">데모 체험하기</Link>
                  </Button>
                </SheetClose>
              </div>
            )}
          </div>

          <div className="mt-3 border-t pt-3">
            <LanguageSwitcher />
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  );
}

// 👑 PRO 메뉴 위에 뿌리는 별빛 셋. 순수 장식이라 aria-hidden으로 접근성 트리에서
// 빼고, 위치·크기·시차와 모션 최소화 대응은 전부 styles/index.css가 갖는다.
// 부모에 .pro-sparkles(= position: relative)가 있어야 제자리에 뜬다.
function ProSparkles() {
  return (
    <span aria-hidden>
      <span className="pro-sparkle pro-sparkle-a" />
      <span className="pro-sparkle pro-sparkle-b" />
      <span className="pro-sparkle pro-sparkle-c" />
    </span>
  );
}

function MobileSectionLabel({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground px-2 pt-3 pb-1 text-xs font-medium">{children}</p>;
}

function MobileLink({
  href,
  active = false,
  className,
  children,
}: {
  href: string;
  active?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <SheetClose asChild>
      <Link
        href={href}
        className={cn(
          'flex items-center gap-2 rounded-md px-2 py-2 text-sm',
          active ? 'bg-accent font-medium' : 'hover:bg-accent',
          className,
        )}
      >
        {children}
      </Link>
    </SheetClose>
  );
}
