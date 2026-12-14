import Image from 'next/image';
import Link from 'next/link';

// Shared header logo for both shells (PublicShell, AdminShell). Callers only
// declare which host they are (isAdmin); the link target + label live here so
// both headers stay in sync and there's a single place to edit logo content.
// `label` becomes the logo image's alt text — the brand name a crawler reads
// on every public page — so it uses the Korean form the site is searched by.
const LOGO_CONFIG = {
  public: { href: '/', label: '캠페인 허브' },
  admin: { href: '/admin/dashboard', label: '캠페인 허브 Admin' },
} as const;

export function Logo({ isAdmin = false }: { isAdmin?: boolean }) {
  const { href, label } = LOGO_CONFIG[isAdmin ? 'admin' : 'public'];
  return (
    <Link href={href} className="flex shrink-0 items-center gap-2">
      {/* width/height = SVG intrinsic size (150×30) — next/image uses them only
          for the aspect ratio. Rendered size is h-7 + w-auto: 높이만 고정하고
          너비는 비율대로 자동 계산되어 콘텐츠 크기를 유지한다. shrink-0은 flex
          헤더에서 로고가 압축되는 걸 막는다. */}
      <Image
        src="/icons/logo/logo.svg"
        alt={label}
        width={150}
        height={30}
        className="h-7 w-auto"
      />
      {isAdmin && <span className="text-sm font-semibold">관리자</span>}
    </Link>
  );
}
