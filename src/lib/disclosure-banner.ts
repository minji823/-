import { PUBLIC_SITE_ORIGIN } from '@/lib/http/public-url';

// 공정위(『추천·보증 등에 관한 심사지침』) 경제적 이해관계 표시 배너 — 인플루언서가
// 리턴 콘텐츠 본문에 삽입한다. 배너 URL은 우리 통제 밖(네이버 블로그·티스토리
// 본문)에 박힌 채 게시물 유지 의무 기간(약관 §21, 최소 1년) 내내 살아 있어야
// 하므로 다음 두 가지를 지킨다:
//
//   1. 서명 URL 금지 — 만료되면 이미 발행된 모든 게시물의 표기가 동시에 깨진다.
//   2. Supabase Storage public URL 금지 — 프로젝트 ref가 외부 게시물에 영구히
//      박혀 스토리지 이전이 불가능해지고, 핫링크 트래픽이 전부 Supabase egress로
//      잡힌다.
//
// 대신 정적 에셋을 자체 도메인 고정 경로로 발행한다. 캐시 헤더는 next.config.ts의
// `/disclosure/:path*` 룰 참고.
//
// 한국어 배너 하나만 운영한다 — 공정위 표시 의무는 국내 소비자 대상 게시물에
// 걸리는 규정이라 다국어 배너가 필요 없다. 파일명에 `ko`를 남겨둔 건 나중에 다른
// 언어가 필요해져도 이 URL은 그대로 두기 위해서다(발행된 게시물이 안 깨진다).
export const DISCLOSURE_BANNER_PATH = '/disclosure/ko.png';

// 인플루언서가 복사해 블로그 본문에 붙여넣는 절대 URL.
export const DISCLOSURE_BANNER_URL = `${PUBLIC_SITE_ORIGIN}${DISCLOSURE_BANNER_PATH}`;

// 배너 원본의 픽셀 규격 = 앱 미리보기 표시 크기(1:1). 미리보기가 레이아웃을
// 예약할 때 쓰므로, 원본을 교체하면서 비율이 달라지면 여기도 같이 고쳐야 CLS가
// 안 생긴다. 이 상수는 우리 앱 안에서만 쓰인다 — 블로그 에디터는 URL이 돌려주는
// PNG의 픽셀 크기만 보므로, 여기를 바꿔도 블로그 쪽 표시에는 영향이 없다.
export const DISCLOSURE_BANNER_WIDTH = 262;
export const DISCLOSURE_BANNER_HEIGHT = 50;

// 배너 이미지에 새겨진 문구. alt 텍스트와 배너 원본이 어긋나지 않도록 한 곳에
// 둔다 — 이미지가 로드되지 않아도 표기 문구는 읽혀야 한다. 법무 검토 대상이므로
// 임의 수정 금지 (CLAUDE.md §4).
export const DISCLOSURE_BANNER_TEXT =
  '본 포스팅은 캠페인 허브를 통해 서비스를 제공받아 작성한 글입니다.';

// ── 원고료 지급 배너 (2026-11-27 운영 요청) ─────────────────────────────────
//
// 원고료를 지급하는 캠페인(기자단, 그리고 「원고료 지급」을 고른 체험단·PRO —
// paysManuscriptFee)은 경제적 대가가 서비스가 아니라 원고료라서 이 배너를 쓴다.
// 문구·이미지는 운영팀이 스레드로 확정해 전달한 것이다.
//
// **위 배너와 다른 경로로 둔다.** 기존 경로의 파일을 갈아 끼우면 이미 발행된 게시물
// (원고료 없는 체험단 글 포함)의 표기까지 함께 바뀐다. 새 경로로 두면 이미 박힌
// 배너는 그대로 남고, 배포 뒤 복사해 가는 글부터 새 배너가 붙는다. 캐시·CORS 헤더는
// 같은 `/disclosure/:path*` 룰이 그대로 덮는다.
export const DISCLOSURE_FEE_BANNER_PATH = '/disclosure/ko-fee.png';
export const DISCLOSURE_FEE_BANNER_URL = `${PUBLIC_SITE_ORIGIN}${DISCLOSURE_FEE_BANNER_PATH}`;
// 전달받은 원본이 위 배너보다 3px 넓다 — 미리보기 레이아웃 예약용이라 원본 그대로 적는다.
export const DISCLOSURE_FEE_BANNER_WIDTH = 265;
export const DISCLOSURE_FEE_BANNER_HEIGHT = 50;
// 법무 검토 대상 문구 — 임의 수정 금지 (CLAUDE.md §4).
export const DISCLOSURE_FEE_BANNER_TEXT =
  '본 포스팅은 캠페인 허브를 통해 원고료를 지급받아 작성한 글입니다.';

export interface DisclosureBanner {
  path: string;
  url: string;
  width: number;
  height: number;
  text: string;
}

// 캠페인에 맞는 배너. 인자는 paysManuscriptFee의 답이다.
export function disclosureBannerFor(paysFee: boolean): DisclosureBanner {
  return paysFee
    ? {
        path: DISCLOSURE_FEE_BANNER_PATH,
        url: DISCLOSURE_FEE_BANNER_URL,
        width: DISCLOSURE_FEE_BANNER_WIDTH,
        height: DISCLOSURE_FEE_BANNER_HEIGHT,
        text: DISCLOSURE_FEE_BANNER_TEXT,
      }
    : {
        path: DISCLOSURE_BANNER_PATH,
        url: DISCLOSURE_BANNER_URL,
        width: DISCLOSURE_BANNER_WIDTH,
        height: DISCLOSURE_BANNER_HEIGHT,
        text: DISCLOSURE_BANNER_TEXT,
      };
}
