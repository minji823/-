// 3-level uniform classification — all three values are required for every
// campaign regardless of campaignType.

import type { ExtraApplicationField } from './application-extra-field';
import type { CampaignExtraScheduleView, CampaignExtraSectionView } from './campaign-extra-field';
import type { SocialPlatform } from './social';
import { firstApplicableDate, type VisitWindow } from './visit-window';

export type CampaignType = 'sponsorship' | 'paid_article' | 'event' | 'pro';

// 이 순서가 곧 화면 노출 순서다 — GNB·모바일 메뉴·필터 탭·어드민 셀렉트가 모두
// 이 배열을 map한다. pro는 상위 인플루언서 전용이라 나머지 셋과 성격이 달라
// 맨 뒤에 두고, GNB에서는 구분선으로 한 번 더 떼어 놓는다(PublicShell).
// DB enum 순서와는 무관하다 — 그쪽은 ADD VALUE라 어차피 끝에 붙어 있다.
export const CAMPAIGN_TYPES: readonly CampaignType[] = [
  'sponsorship',
  'paid_article',
  'event',
  'pro',
] as const;

// 유형별 공개 목록 라우트. **식별자와 URL이 다르다** — paid_article은
// /campaigns/paid다(위 주석의 용어 통일 참고). GNB(PublicShell)·sitemap.xml·
// 상세 페이지 breadcrumb이 모두 이 맵을 쓴다. 세 곳에 따로 적어 두면 라우트가
// 바뀔 때 한 곳을 빠뜨린다.
export const CAMPAIGN_TYPE_PATH: Record<CampaignType, string> = {
  sponsorship: '/campaigns/sponsorship',
  paid_article: '/campaigns/paid',
  event: '/campaigns/event',
  pro: '/campaigns/pro',
};

// 어드민(한국어 전용) 화면용 라벨. 사용자 화면은 i18n `enums.campaignType.*`.
//
// **표기와 식별자가 다르다 (2026-08-28 용어 통일).** 화면·문서 표기를 협찬 →
// 체험단, 원고료 → 기자단으로 바꾸면서 **코드 식별자와 DB enum 값은 그대로 뒀다**:
//
//   sponsorship  ↔ 체험단   (Experience / Trải nghiệm)
//   paid_article ↔ 기자단   (Press / Báo chí)
//
// 식별자까지 바꾸면 DB enum 값 마이그레이션 + 참조 RLS 정책 재작성 + 공유·북마크된
// URL(/campaigns/sponsorship, /campaigns/paid) 파기가 따라온다. 표기만 바꾸는 쪽이
// 되돌리기 쉽고 운영 리스크가 없어서 이 경계로 잡았다. 그래서 `paidArticleFee`처럼
// 식별자에 남은 옛 이름은 오타가 아니다 — 바꾸려면 별도 작업으로 잡아야 한다.
//
// **「원고료」는 살아 있다** — 기자단 캠페인이 지급하는 *금액*의 이름이라 타입명과
// 별개다. 「기자단 캠페인의 원고료 350,000원」이 맞는 표기다. 알림톡 등록본
// (`원고료 : #{원고료금액}원`)도 심사 통과 문구라 그대로 둔다.
//
// **「협찬」도 살아 있다** — 담당부서 확인(2026-08-28): 체험단을 *통해 제공되는*
// 협찬 서비스·상품을 가리키는 말로는 계속 쓴다. 바뀐 것은 **캠페인 유형의 이름**뿐이다.
//   「협찬 상품 비용이 청구됩니다」  ← 제공된 물건. 그대로 둔다
//   「협찬 캠페인을 모집합니다」     ← 유형 이름. 체험단으로 바꾼다
// 「협찬 표기」(공정위 경제적 대가 표시)도 법정 용어라 유지한다.
//
// pro는 라벨 자체에 왕관 이모지를 담는다 — 2026-08-07 회의에서 "외부 표시는
// 이모지 포함, 코드에서는 pro"로 정했다. 그래서 유형 아이콘은 두지 않는다
// (campaignTypeIcons.pro === null) — 안 그러면 왕관이 두 번 나온다.
export const CAMPAIGN_TYPE_LABEL: Record<CampaignType, string> = {
  sponsorship: '체험단',
  paid_article: '기자단',
  event: '이벤트',
  pro: '👑 PRO',
};

// 체험단과 동일하게 운영하는 타입 — 본문 섹션 구성(유의사항 포함)·테마 허용 범위·
// 유의사항 기본값이 sponsorship과 같다. 2026-08-07 회의: "이외 운영 형태는 기존
// 체험단 타입과 동일함".
export function isSponsorshipLike(type: CampaignType): boolean {
  return type === 'sponsorship' || type === 'pro';
}

export function isPaidArticle(type: CampaignType): boolean {
  return type === 'paid_article';
}

// 알림톡 통합 템플릿의 `#{캠페인유형}` 자리에 들어가는 값. 승인된 등록본이 이 두
// 낱말만 전제하므로 유니온으로 좁혀 둔다.
export type AlimtalkCampaignTypeLabel = '체험단' | '기자단';

// CAMPAIGN_TYPE_LABEL을 그대로 쓰면 안 된다 — event·pro까지 섞이고, pro의
// 「👑 PRO」는 보조평면 문자라 카카오가 `?`로 치환해 본문이 등록본과 어긋난다.
// event·pro는 체험단과 동일하게 운영하므로(isSponsorshipLike) 「체험단」으로 묶는다.
export function alimtalkCampaignTypeLabel(type: CampaignType): AlimtalkCampaignTypeLabel {
  return isPaidArticle(type) ? '기자단' : '체험단';
}

// 기자단 캠페인의 하위 종류(Campaign.paidArticleKind). CampaignType을 둘로 쪼개는
// 대신 서브타입으로 둔 이유는 GNB·라우트(/campaigns/paid)·목록 필터가 "기자단"
// 하나로 묶여 있고, 이 값이 갈라놓는 것은 리턴 제출 시 받는 서류뿐이라서다.
// 2026-08-10 회의 결정.
export type PaidArticleKind = 'simple' | 'top_exposure';

export const PAID_ARTICLE_KINDS: readonly PaidArticleKind[] = ['simple', 'top_exposure'] as const;

export const PAID_ARTICLE_KIND_LABEL: Record<PaidArticleKind, string> = {
  simple: '단순 업로드형',
  top_exposure: '상단 노출 업로드형',
};

// 목록 뱃지처럼 좁은 자리에 유형과 함께 붙이는 축약 표기 — `기자단, 상단`.
// 전체 라벨(`상단 노출 업로드형`)을 뱃지에 넣으면 한 칸을 다 차지한다.
export const PAID_ARTICLE_KIND_SHORT_LABEL: Record<PaidArticleKind, string> = {
  simple: '일반',
  top_exposure: '상단',
};

// 어드민 화면의 캠페인 유형 뱃지 문구. 기자단은 종류까지 한 뱃지에 담아
// `기자단, 상단` / `기자단, 일반`으로 보여준다 — 목록에서 두 종류를 구분하려면
// 뱃지를 하나 더 붙이는 대신 이쪽이 칸을 덜 먹는다. 다른 타입은 라벨 그대로.
// 종류가 아직 비어 있는 행(마이그레이션 직후)은 `기자단`으로만 보인다.
export function campaignTypeAdminLabel(type: CampaignType, kind?: PaidArticleKind | null): string {
  const base = CAMPAIGN_TYPE_LABEL[type];
  return isPaidArticle(type) && kind ? `${base}(${PAID_ARTICLE_KIND_SHORT_LABEL[kind]})` : base;
}

// 어드민 폼 셀렉트 아래 보조 설명. 두 종류의 차이가 "무엇을 확인하는가"라서
// 라벨만으로는 구분이 안 된다.
export const PAID_ARTICLE_KIND_HINT: Record<PaidArticleKind, string> = {
  simple: '콘텐츠 업로드 여부만 확인합니다.',
  top_exposure: '지정 키워드 검색 시 네이버 상단 노출이 필요하며, 캡쳐 이미지를 받아 확인합니다.',
};

// paid_article 이면 서브타입이 반드시 있어야 하고, 다른 타입이면 반드시 없어야
// 한다. 폼이 셀렉트를 조건부로 렌더하지만 서버가 1차 방어선이므로 생성·수정
// 액션이 이 함수로 다시 본다. 통과면 null, 아니면 그대로 보여줄 한국어 사유.
export function validatePaidArticleKind(
  type: CampaignType,
  kind: PaidArticleKind | null,
): string | null {
  if (isPaidArticle(type)) {
    return kind ? null : '기자단 캠페인은 기자단 종류를 선택해야 합니다.';
  }
  return kind ? '기자단 종류는 기자단 캠페인에만 설정할 수 있습니다.' : null;
}

// 원고료 금액 상한. 실수로 0을 더 붙이는 것(3,500,000원 → 35,000,000원)을 막는
// 정도의 방어선이지 정책 상한은 아니다.
export const PAID_ARTICLE_FEE_MAX = 100_000_000;

// 원고료는 원화로만 지급한다 (2026-08-11 결정) — 통화 컬럼을 두지 않는다.
// 표기는 이 함수 한 곳에서 만든다: "350,000원".
export function formatPaidArticleFee(fee: number): string {
  return `${fee.toLocaleString('ko-KR')}원`;
}

// 체험단·PRO의 「원고료 지급」 옵션(2026-11-27 운영 요청). 체험 혜택과 원고료를 함께
// 주는 캠페인이다 — 참여 흐름은 체험단 그대로이고, 리턴 제출 때 기자단과 같은 정산
// 서류를 받으며, 검수 승인 뒤에 지급 완료 단계가 붙는다. 이벤트에는 두지 않는다.
export function allowsManuscriptFeeOption(type: CampaignType): boolean {
  return isSponsorshipLike(type);
}

// 이 캠페인이 원고료를 지급하는지 — 정산 서류·지급 완료 단계·스폰서 배너 문구가 모두
// 이 답 하나를 본다. 기자단은 항상 지급한다.
//
// **별도 on/off 컬럼을 두지 않고 금액(paidArticleFee)의 유무가 곧 지급 여부다.** 금액
// 없는 「지급」이나 금액 있는 「미지급」은 의미가 없어서, 컬럼을 둘로 나누면 두 값이
// 어긋나는 상태만 하나 더 생긴다. 폼의 지급/미지급 선택은 금액 칸을 여닫는 UI이고,
// 미지급을 고르면 금액이 null로 저장된다.
export function paysManuscriptFee(type: CampaignType, fee: number | null | undefined): boolean {
  if (isPaidArticle(type)) return true;
  return allowsManuscriptFeeOption(type) && fee != null;
}

// 서버 쪽 Prisma 행을 그대로 넘기는 형태. paidArticleFee를 **필수 키**로 받는다 —
// select에서 빠뜨리면 조용히 「미지급」으로 읽히는 대신 컴파일러가 잡는다.
export function campaignPaysFee(campaign: {
  campaignType: CampaignType;
  paidArticleFee: number | null;
}): boolean {
  return paysManuscriptFee(campaign.campaignType, campaign.paidArticleFee);
}

// paidArticleKind와 같은 규약 — 기자단이면 필수, 그 외 타입이면 반드시 비어 있어야
// 한다. 필수인 이유는 선정 알림톡이 `원고료 : #{원고료금액}원` 형태라
// 빈 값이면 "원고료 : 원"으로 나가기 때문이다.
//
// 체험단·PRO는 선택이다 — null이면 「미지급」, 값이 있으면 「지급」(paysManuscriptFee).
// 지급을 골랐는데 금액이 빈 경우는 폼이 막는다(서버에는 null = 미지급으로 온다).
//
// 소수점은 받지 않는다 — 원은 소수 단위가 없다.
export function validatePaidArticleFee(type: CampaignType, fee: number | null): string | null {
  if (!isPaidArticle(type)) {
    if (fee === null) return null;
    if (!allowsManuscriptFeeOption(type)) {
      return '원고료 금액은 기자단·체험단·PRO 캠페인에만 설정할 수 있습니다.';
    }
  } else if (fee === null) {
    return '기자단 캠페인은 원고료 금액을 입력해야 합니다.';
  }
  if (!Number.isInteger(fee) || fee <= 0) return '원고료 금액은 1원 이상의 정수여야 합니다.';
  if (fee > PAID_ARTICLE_FEE_MAX) return '원고료 금액이 너무 큽니다. 다시 확인해 주세요.';
  return null;
}

// 콘텐츠 가이드 한 줄 요약 길이 상한 — 섹션 제목 아래 한 줄로 읽히는 값이고,
// 알림톡 치환 변수로도 들어가므로 문단이 되면 안 된다.
export const CONTENT_GUIDE_SUMMARY_MAX_LENGTH = 200;

// 기준인원 상한. 신청 폼이 이 수만큼 셀렉트 항목을 그리므로 목록 길이 상한이기도
// 하고, 실수로 0을 더 붙이는 것(2명 → 20명)을 막는 방어선이기도 하다.
export const BASE_HEADCOUNT_MAX = 20;
// 어드민 폼 신규 기본값. 숙소 2인 1실이 가장 흔한 기준이라 마이그레이션 백필도
// 같은 값을 썼다 — 두 자리가 갈라지지 않게 상수 하나를 본다.
export const BASE_HEADCOUNT_DEFAULT = 2;

// 기준인원·자사몰 링크의 게이트는 **isPaidArticle이 아니라 collectsHeadcount**다.
// paidArticleKind·paidArticleFee는 "기자단 고유 속성"이라 타입을 직접 보지만, 이 둘은
// "인원을 받는가"에 딸린 값이다. 같은 근거를 쓰면 인원을 받지 않는 유형이 하나 더
// 생겨도 폼·서버 액션·신청 폼이 함께 움직인다.
function collectsHeadcount(type: CampaignType): boolean {
  return applicationFieldConfig(type).collectsHeadcount;
}

// 기준인원 — 신청 한 건에 무료로 제공되는 인원 상한(성인+소아). 모집 인원
// (totalSpots)과 축이 다르다: 저건 몇 명을 뽑나, 이건 뽑힌 한 명이 몇 명까지
// 데려오나. 인원을 받는 유형이면 필수, 기자단이면 있어선 안 된다.
export function validateBaseHeadcount(type: CampaignType, value: number | null): string | null {
  if (!collectsHeadcount(type)) {
    return value === null ? null : '기준인원은 인원을 입력받는 캠페인에만 설정할 수 있습니다.';
  }
  if (value === null) return '기준인원을 입력해주세요.';
  if (!Number.isInteger(value) || value < 1) return '기준인원은 1명 이상의 정수여야 합니다.';
  if (value > BASE_HEADCOUNT_MAX) return `기준인원은 ${BASE_HEADCOUNT_MAX}명 이하로 입력해주세요.`;
  return null;
}

// 자사몰 링크 — 기준인원을 넘는 동행을 신청자가 직접 예약하는 주소. **선택 입력**이다:
// 초과분을 받을 자사몰 상품이 없는 캠페인도 있어서, 링크가 없으면 신청 폼이
// 「추가인원 예약하러가기」 버튼을 그리지 않고 인원 상한만 안내한다.
// 기준인원과 달리 필수가 아니지만 게이트는 같다 — 인원을 받지 않는 유형에는
// 애초에 초과분이라는 개념이 없어 값이 있어선 안 된다.
//
// http(s)만 받는 것은 형식 검사이자 **보안 검사**다 — 이 값이 신청 폼에서
// <Link href={storeUrl} target="_blank">로 그대로 렌더되므로 javascript: 스킴이
// 통과하면 그 자리가 스크립트 실행 지점이 된다.
export function validateStoreUrl(type: CampaignType, url: string | null): string | null {
  const trimmed = url?.trim() || null;
  if (!collectsHeadcount(type)) {
    return trimmed === null ? null : '자사몰 링크는 인원을 입력받는 캠페인에만 설정할 수 있습니다.';
  }
  if (trimmed === null) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '자사몰 링크는 http(s)로 시작하는 주소여야 합니다.';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '자사몰 링크는 http(s)로 시작하는 주소여야 합니다.';
  }
  return null;
}

// 신청 폼이 캠페인 타입에 따라 달라지는 지점을 한 곳에 모은다 — 라벨을 화면마다
// 삼항 연산자로 흩뿌리면 기자단 건에 "이용 희망일 / 성인 0명 · 소아 0명"이 남는다.
// 폼·서버 액션·읽기 화면(마이페이지·어드민 상세)이 모두 이 설정을 근거로 쓴다.
// getCampaignBodySections가 본문 섹션에 하는 일과 같은 역할.
export interface ApplicationFieldConfig {
  // 기자단은 업장을 방문하지 않는다 — 같은 visitDate 컬럼을 쓰지만 의미가
  // "이용 희망일"이 아니라 "컨텐츠 발행 가능일"이다 (2026-08-10 회의).
  visitDateLabel: string;
  // 목록 카드·표 셀처럼 한 줄에 여러 값을 이어 붙이는 자리용 축약 라벨. 전체 라벨을
  // 그대로 쓰면 카드 한 줄이 라벨로만 차버린다.
  visitDateShortLabel: string;
  // 기자단은 성인·소아 인원을 받지 않는다. false면 폼이 입력을 감추고 0/0으로
  // 저장하며, 읽기 화면도 인원 줄을 그리지 않는다.
  collectsHeadcount: boolean;
  // 일정 변경 요청을 받을지. 양쪽 다 true다 — 기자단도 컨텐츠 발행 가능일을 바꿀 수
  // 있어야 한다는 요구가 확정됐다(2026-08-14). 알림톡은 타입별로 다른 템플릿을 쓴다
  // (sendPublishDateChangedAlimtalk 등) — 심사 통과본의 본문이 "이용 일시"를 가리켜
  // 발행일 변경 건에 그대로 보내면 문구가 어긋나기 때문이다.
  allowsScheduleChange: boolean;
  // 「이용 불가 안내」(업체 사정으로 그 날짜 진행이 어렵다)를 보낼 수 있는지.
  // 기자단은 false — 방문할 업장도, 이용일도 없어서 보낼 상황 자체가 없다.
  // **이 플래그가 없으면 기자단 건에 "이용 예정 일시"가 박힌 해당 템플릿이 나간다.**
  showsUnavailableNotice: boolean;
}

const SPONSORSHIP_APPLICATION_FIELDS: ApplicationFieldConfig = {
  visitDateLabel: '이용 희망일',
  visitDateShortLabel: '이용일',
  collectsHeadcount: true,
  allowsScheduleChange: true,
  showsUnavailableNotice: true,
};

const PAID_ARTICLE_APPLICATION_FIELDS: ApplicationFieldConfig = {
  visitDateLabel: '컨텐츠 발행 가능일',
  visitDateShortLabel: '발행 가능일',
  collectsHeadcount: false,
  allowsScheduleChange: true,
  showsUnavailableNotice: false,
};

export function applicationFieldConfig(type: CampaignType): ApplicationFieldConfig {
  return isPaidArticle(type) ? PAID_ARTICLE_APPLICATION_FIELDS : SPONSORSHIP_APPLICATION_FIELDS;
}

// 이용 희망일 라벨에 덧붙이는 괄호 설명. 숙소는 1박 이상이라 날짜 하나만 받으면
// 그게 체크인인지 체크아웃인지 알 수 없어 문의로 되돌아온다.
//
// **라벨 옆 표시에만 쓴다.** visitDateLabel 자체를 늘리지 않는 이유는 그 값이
// 검증 문구("...을 선택해주세요")와 달력 placeholder("... 선택")에도 그대로
// 들어가기 때문이다 — "이용 희망일 (체크인 기준)을 선택해주세요"가 된다.
//
// 체험 흐름(체험단·이벤트·PRO) 전부에 붙는다 — 세 타입 모두 실제로 숙박하므로 같은
// 모호함이 있다. 기자단만 빠지는데, 그쪽 날짜는 이용일이 아니라 「컨텐츠 발행
// 가능일」이어서 체크인이라는 개념 자체가 없다.
export function visitDateLabelNote(type: CampaignType, theme: Theme): string | null {
  return !isPaidArticle(type) && theme === 'accommodation' ? '(체크인 기준)' : null;
}

// 필수 삽입 키워드·해시태그 한 캠페인당 상한. 폼이 입력을 막고 서버가 다시 센다.
export const REQUIRED_KEYWORD_MAX = 20;
export const REQUIRED_HASHTAG_MAX = 20;
// 한 개 길이 상한. 게시물에 그대로 넣는 값이라 문장이 들어오면 잘못 입력한 것이다.
export const REQUIRED_KEYWORD_MAX_LENGTH = 40;

// 공통 정리 — 앞의 #를 떼고(표시할 때 붙인다) 연속 공백을 하나로 줄인다.
function tidy(raw: string): string {
  return raw.replace(/^#+/, '').replace(/\s+/g, ' ').trim();
}

// 대소문자 무시 중복 제거. 저장 형태를 하나로 고정해 두는 게 핵심이다 — 제목을
// 대조할 때 `#캠페인허브` / `캠페인허브` / ` 캠페인허브 `이 섞여 있으면 판정이 흔들린다.
function dedupe(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

// 키워드 정규화 — **띄어쓰기를 보존한다.** "푸꾸옥 중부 카페"는 하나의 검색어 구문이라
// 공백으로 쪼개면 "푸꾸옥"·"중부"·"카페" 세 조건이 되어 뜻이 달라진다. 그래서 구분자는
// 쉼표·줄바꿈뿐이다(태그 입력은 Enter로도 확정한다).
export function normalizeKeywords(raw: readonly string[]): string[] {
  return dedupe(raw.flatMap((item) => item.split(/[,\n]+/).map(tidy)));
}

// 해시태그 정규화 — 이쪽은 공백으로도 쪼갠다. 해시태그에는 공백이 들어갈 수 없고,
// "#a #b #c"처럼 한 줄로 붙여 넣는 입력이 실제로 가장 흔하다.
export function normalizeHashtags(raw: readonly string[]): string[] {
  return dedupe(raw.flatMap((item) => item.split(/[\s,]+/).map(tidy)));
}

// 화면 표기 — 저장은 # 없이 하고 보여줄 때만 붙인다.
export function keywordHashtag(keyword: string): string {
  return `#${keyword}`;
}

// 생성·수정 액션의 서버측 검증. 통과면 null, 아니면 그대로 보여줄 한국어 사유.
export function validateRequiredKeywords(keywords: readonly string[]): string | null {
  return validateTagList(keywords, '필수 삽입 키워드', '키워드', REQUIRED_KEYWORD_MAX);
}

export function validateRequiredHashtags(hashtags: readonly string[]): string | null {
  return validateTagList(hashtags, '필수 삽입 해시태그', '해시태그', REQUIRED_HASHTAG_MAX);
}

function validateTagList(
  values: readonly string[],
  listLabel: string,
  itemLabel: string,
  max: number,
): string | null {
  if (values.length > max) {
    return `${listLabel}는 최대 ${max}개까지 등록할 수 있습니다.`;
  }
  const tooLong = values.find((v) => v.length > REQUIRED_KEYWORD_MAX_LENGTH);
  if (tooLong) {
    return `${itemLabel}는 ${REQUIRED_KEYWORD_MAX_LENGTH}자 이하여야 합니다: ${tooLong.slice(0, 20)}…`;
  }
  return null;
}

export type City = 'phu_quoc' | 'nha_trang' | 'da_nang';

export const CITIES: readonly City[] = ['phu_quoc', 'nha_trang', 'da_nang'] as const;

export const CITY_LABEL: Record<City, string> = {
  phu_quoc: '푸꾸옥',
  nha_trang: '나트랑',
  da_nang: '다낭',
};

// City icons delivered by 담당부서, served from public/icons/cities.
// Filenames match the City enum keys (e.g. phu_quoc.svg) so the path is
// derivable — no per-city map to keep in sync. Used by CityGridMenu (home)
// and the city list page.
export function cityIconUrl(city: City): string {
  return `/icons/cities/${city}.svg`;
}

export type Theme = 'accommodation' | 'tour_ticket' | 'vehicle' | 'food' | 'massage' | 'shopping';

export const THEMES: readonly Theme[] = [
  'accommodation',
  'tour_ticket',
  'vehicle',
  'food',
  'massage',
  'shopping',
] as const;

export const THEME_LABEL: Record<Theme, string> = {
  accommodation: '숙소',
  tour_ticket: '투어&티켓',
  vehicle: '차량',
  food: '맛집',
  massage: '마사지',
  shopping: '쇼핑',
};

// Themes restricted to a subset of campaign types. A theme absent from this map
// is available for every campaign type. 쇼핑(shopping)은 체험단·PRO·기자단 전용 —
// 이벤트 캠페인에는 존재하지 않는다. Single source of truth consumed by the admin
// form (options) and the create/update server action (validation).
const THEME_CAMPAIGN_TYPES: Partial<Record<Theme, readonly CampaignType[]>> = {
  shopping: ['sponsorship', 'pro', 'paid_article'],
};

// Themes selectable for a given campaign type, in THEMES order.
export function themesForCampaignType(type: CampaignType): readonly Theme[] {
  return THEMES.filter((theme) => {
    const allowed = THEME_CAMPAIGN_TYPES[theme];
    return !allowed || allowed.includes(type);
  });
}

// Whether a theme may be paired with a campaign type. Server-side gate for the
// create/update path — the form restricts the dropdown, this is the 1차 방어선.
export function isThemeAllowedForCampaignType(type: CampaignType, theme: Theme): boolean {
  const allowed = THEME_CAMPAIGN_TYPES[theme];
  return !allowed || allowed.includes(type);
}

// pending_review → active → closed
// pending_review → rejected (admin denial; brand can revise → pending_review)
// Admin-created campaigns can skip approval and go directly to active.
// Visibility (public listing) is a separate axis — see Campaign.isVisible.
export type CampaignStatus = 'pending_review' | 'active' | 'closed' | 'rejected';

export const CAMPAIGN_STATUSES: readonly CampaignStatus[] = [
  'pending_review',
  'active',
  'closed',
  'rejected',
] as const;

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  pending_review: '승인 대기',
  active: '모집 중',
  closed: '마감',
  rejected: '승인 거절',
};

// 마감 판정에 필요한 최소 필드. 구조적 타이핑이라 공개 뷰(Campaign)·어드민 목록 행
// (AdminCampaignListRow)·신청 액션의 Prisma select 결과가 모두 그대로 들어온다.
// applicationEndAt이 두 형태인 이유: 공개 뷰는 `?: string`, 어드민 행은 `string | null`.
export interface CampaignClosureFields {
  status: CampaignStatus;
  applicationEndAt?: string | null; // YYYY-MM-DD. 상시모집이면 없다.
  // 필수다 — 빠뜨린 호출처가 「고를 날짜 없음」 마감을 조용히 놓치지 않게 타입으로 잡는다.
  visitWindow: VisitWindow;
}

/**
 * 마감 사유. 관리자 목록이 사유별 뱃지를 달고, 상세 화면이 `no_dates`일 때 안내를
 * 덧붙인다. 공개 화면의 「마감」 뱃지 자체는 사유를 가리지 않는다.
 */
export type CampaignClosureReason = 'manual' | 'ended' | 'no_dates';

/**
 * 캠페인이 신청을 더 받지 않는 상태인지. **목록 카드 · 상세 CTA · 신청 서버 액션이
 * 모두 이 함수 하나를 본다** — 예전엔 같은 판정이 세 컴포넌트에 복붙돼 있었고 서버는
 * 아예 보지 않아, 신청 종료일이 지난 캠페인에 신청이 그대로 들어왔다.
 *
 * 마감의 근거는 셋이다:
 *   1. 관리자 수동 마감(`status === 'closed'`)
 *   2. 신청 종료일 경과 — **파생 판정이라 DB status는 `active`로 남는다.** 크론으로
 *      상태를 옮기지 않는 이유는 자정에 즉시 반영돼야 하고(크론은 최대 하루 늦다),
 *      호스트 crontab 등록이라는 운영 절차를 하나 더 만들 값어치가 없어서다.
 *   3. 고를 수 있는 날짜 없음 — 신청 하한(오늘 + 4일) 이후로 이용 가능 기간에 남은
 *      날이 없다(firstApplicableDate). 2와 같은 파생 판정이다. 달력이 전부 회색인데
 *      「모집중」으로 열려 있으면 폼을 다 채운 뒤에야 막힌 것을 안다.
 *
 * **`spotsAvailable`은 보지 않는다.** 선정이 수동이라 취소·미선정으로 자리가 다시 나고,
 * 모집 인원보다 많이 신청받는 것도 정상이다 — 잔여석 0은 마감이 아니다.
 *
 * 상시모집(`applicationEndAt` 없음)은 2의 대상이 아니다. 수동 마감과 3은 걸린다.
 *
 * 경계는 `<`이지 `<=`가 아니다: 화면에 "~2026-09-22"로 보이는 값은 **그 날까지** 신청
 * 가능하다는 뜻이라 종료일 당일은 하루 종일 모집 중이다. 뒤집으면 하루씩 일찍 마감된다.
 * `YYYY-MM-DD`는 사전식 순서가 곧 시간순이라 문자열 비교로 충분하다.
 *
 * @param today **반드시 `kstToday()`로 만들어 넘긴다.** 클라이언트에서 `new Date()`로
 *   잡으면 자정 경계·해외 접속에서 SSR 결과와 어긋난다 (`daysUntil`과 같은 규약).
 */
export function campaignClosureReason(
  c: CampaignClosureFields,
  today: string,
): CampaignClosureReason | null {
  if (c.status === 'closed') return 'manual';
  if (c.applicationEndAt && c.applicationEndAt < today) return 'ended';
  if (firstApplicableDate(c.visitWindow, today) === null) return 'no_dates';
  return null;
}

export function isCampaignClosed(c: CampaignClosureFields, today: string): boolean {
  return campaignClosureReason(c, today) !== null;
}

// 상세 페이지 세로 이미지 최대 장수. 관리자 폼과 서버 액션이 같은 상한을 쓴다.
export const CAMPAIGN_DETAIL_IMAGE_MAX = 10;

// 지원건별 콘텐츠 작성용 이미지(Application.contentAssetUrls) 최대 장수.
// 2026-08-10 회의: "최대 25개". 상세 이미지와 같은 버킷·같은 업로드 액션을 쓰지만
// 장수 상한만 다르다 — 인플루언서가 골라 쓰는 소재라 여유를 둔다.
export const CONTENT_ASSET_IMAGE_MAX = 25;

// Resize/re-encode rule a browser applies to an image before uploading it.
// Pure data so the domain layer can own the numbers while the canvas work
// lives in src/lib/image-optimize.ts (browser-only).
export interface ImageOptimizeRule {
  // Longest side after resizing, in px. Smaller images are never upscaled.
  maxLongEdge: number;
  // Hard cap on the converted file. JPEG quality (opaque) or PNG resolution
  // (transparent) steps down until it fits.
  maxBytes: number;
  // Images already within maxLongEdge AND at most this size go up untouched —
  // re-encoding an already-light JPEG only costs quality.
  keepOriginalBelowBytes: number;
  // Largest original we accept for conversion. Guards the tab against decoding
  // absurd files; the server never sees the original.
  sourceMaxBytes: number;
  sourceMaxLabel: string;
}

// 콘텐츠 작성용 사진은 운영팀이 카메라 원본(수십 MB)을 그대로 고르는 일이 잦다.
// 인플루언서가 내려받아 데스크톱 블로그에 쓰는 용도라 긴 변 2048px이면 본문 폭
// (약 900px)의 레티나 2배를 덮고도 남는다. 불투명 사진은 JPG로 장당 대략 0.5–1.5MB,
// 투명 픽셀이 있으면 내용 보존을 위해 무손실 PNG로 저장한다(image-optimize.ts).
// 저장 공간·다운로드 시간이 원본 대비 크게 준다. 서버 검증(CAMPAIGN_IMAGE_MAX_BYTES,
// 10MB)은 그대로 2차 방어선으로 남는다.
export const CONTENT_ASSET_IMAGE_OPTIMIZE: ImageOptimizeRule = {
  maxLongEdge: 2048,
  maxBytes: 5 * 1024 * 1024,
  keepOriginalBelowBytes: 2 * 1024 * 1024,
  sourceMaxBytes: 100 * 1024 * 1024,
  sourceMaxLabel: '100MB',
};

// 변환 전 원본 1차 검사. GIF는 변환하면 애니메이션이 사라지므로 원본 그대로
// 올리고, 그래서 원래 상한(validateCampaignImageFile)을 그대로 받는다.
export function validateOptimizableImageSource(
  file: { size: number; type: string },
  rule: ImageOptimizeRule,
): string | null {
  if (file.type === 'image/gif') return validateCampaignImageFile(file);
  if (file.size === 0) return '빈 파일입니다.';
  if (!CAMPAIGN_IMAGE_MIME_TYPES.includes(file.type)) {
    return 'JPG/PNG/WebP/GIF 형식만 업로드할 수 있습니다.';
  }
  if (file.size > rule.sourceMaxBytes) {
    return `용량 초과 (원본 ${rule.sourceMaxLabel} 이하만 가능)`;
  }
  return null;
}

// 캠페인 이미지(썸네일·상세 이미지·BlockNote 본문 인라인) 1장 용량 상한.
// 세 곳이 같은 값이어야 한다 — 하나만 낮으면 그쪽이 먼저 우리 문구 대신 자기
// 에러를 뱉는다:
//   1. 이 상수 (uploadCampaignImageAction + 폼의 업로드 전 검사)
//   2. `campaign-content` 버킷 fileSizeLimit (prisma/sql/storage_buckets.ts)
//   3. Server Actions bodySizeLimit (next.config.ts) — 멀티파트 오버헤드 여유 +1MB
// 라벨은 안내·에러 문구에 끼워 넣는 표기라 바이트 값과 함께 고친다.
export const CAMPAIGN_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const CAMPAIGN_IMAGE_MAX_LABEL = '10MB';

export const CAMPAIGN_IMAGE_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
];

// 업로드 전 클라이언트 1차 검사 + 서버 액션 2차 검사가 공유한다. 통과면 null,
// 아니면 사용자에게 그대로 보여줄 한국어 사유.
export function validateCampaignImageFile(file: { size: number; type: string }): string | null {
  if (file.size === 0) return '빈 파일입니다.';
  if (file.size > CAMPAIGN_IMAGE_MAX_BYTES) {
    return `용량 초과 (${CAMPAIGN_IMAGE_MAX_LABEL} 이하만 가능)`;
  }
  if (!CAMPAIGN_IMAGE_MIME_TYPES.includes(file.type)) {
    return 'JPG/PNG/WebP/GIF 형식만 업로드할 수 있습니다.';
  }
  return null;
}

export interface Campaign {
  id: string;
  // 생성 시각(ISO instant). 공개 목록의 기본 정렬(최신순) 키다. 날짜만 잘라 담지
  // 않는 이유는 같은 날 만든 캠페인들의 순서가 흔들리기 때문이다.
  createdAt: string;
  campaignType: CampaignType;
  city: City;
  theme: Theme;
  // 기자단 종류 — campaignType === 'paid_article' 일 때만 값이 있다.
  paidArticleKind?: PaidArticleKind;

  title: string;
  intro: string; // 소개 — one-paragraph summary shown on card + above body
  businessName: string; // 업체명 — defaults to "Campaign Hub" for admin-created

  // 신청기간 — when isAlwaysOpen, start/end are undefined.
  isAlwaysOpen: boolean;
  applicationStartAt?: string; // YYYY-MM-DD
  applicationEndAt?: string; // YYYY-MM-DD

  // 선정자 발표일 — undefined when 상시모집 (renders "콘텐츠 가이드 본문 참고").
  announceAt?: string; // YYYY-MM-DD

  // 콘텐츠 등록기간 — undefined when 상시모집.
  // 미사용 — 어드민 폼이 입력을 받지 않고 저장 시 항상 NULL이다(컬럼만 남겨 둔다).
  // 리턴 마감은 캠페인이 아니라 지원 건의 진행에서 나온다(contentDueAtFor).
  // **다시 마감 근거로 쓰지 말 것** — 신청자마다 다른 실제 마감과 어긋난다.
  contentStartAt?: string; // YYYY-MM-DD
  contentEndAt?: string; // YYYY-MM-DD

  // 이용 가능 기간 · 이용 불가 날짜 — 신청 폼의 이용 희망일(기자단은 컨텐츠 발행
  // 가능일)에 걸리는 제약. **isAlwaysOpen과 무관하다**: 상시모집이면서 특정 기간만
  // 이용 가능한 캠페인이 정상이다. 값이 비면 제약 없음(§domain/visit-window).
  // 스칼라 3개가 아니라 객체 하나인 이유는 소비 지점이 다섯 곳이라, 따로 끌면
  // 한 곳에서 빠뜨려도 컴파일러가 잡아 주지 못하기 때문이다.
  visitWindow: VisitWindow;

  thumbnailUrl?: string;
  // 상세 페이지 세로 이미지 — 배열 순서대로 위에서 아래로 이어 붙여 렌더한다.
  detailImageUrls: string[];

  totalSpots: number;
  // Manually-managed counter that decrements when admin selects an applicant.
  // **마감 판정에는 쓰이지 않는다** — 선정이 수동이라 취소·미선정으로 자리가 다시
  // 나고, 모집 인원보다 많이 신청받는 것도 정상이라 0이 곧 마감이 아니다. 마감은
  // isCampaignClosed(수동 마감 · 신청 종료일 경과 · 고를 날짜 없음)가 혼자 정한다.
  // Distinct from applicantCount, which is the raw count of applications
  // regardless of status.
  spotsAvailable: number;
  // Number of Application rows pointing at this campaign. Surfaced on cards
  // and the detail sidebar as the public-facing "x/totalSpots" indicator
  // (지원 현황 — how many people have applied so far).
  applicantCount: number;

  // 기준인원 — 신청 한 건이 고를 수 있는 인원 상한(성인+소아). totalSpots와 축이
  // 다르다(저건 몇 명을 뽑나, 이건 뽑힌 한 명이 몇 명까지 데려오나).
  // 자사몰 링크 — 그 상한을 넘는 동행을 신청자가 직접 예약하는 주소.
  // 둘 다 인원을 받는 유형에서만 값이 있다(기자단은 undefined).
  baseHeadcount?: number;
  storeUrl?: string;

  // True → influencer apply form collects 이용 시간 alongside 이용 희망일.
  collectsApplicantTime: boolean;

  // Social channels the applicant must provide a URL for (≥1). Apply form marks
  // these required; the rest stay optional. Default [blog].
  requiredSocials: SocialPlatform[];

  // BlockNote block JSON per section. Edited via CampaignBodyEditor; rendered
  // via CampaignBodyView. undefined = empty section. 라벨과 순서는
  // getCampaignBodySections(type)가 정한다 — 두 유형의 순서는 같고 차이는
  // benefitsBody 라벨과 visitReservationBody 유무뿐이다.
  requirementsBody?: unknown; // 신청 조건 (전 유형 공통)
  benefitsBody?: unknown; // 제공 내역 (paid_article: 원고료)
  contentGuideBody?: unknown; // 콘텐츠 가이드
  linksBody?: unknown; // 필수 삽입 링크
  noticeBody?: unknown; // 유의사항 (전 유형 공통, 유형별 기본 문구가 다르다)
  visitReservationBody?: unknown; // 방문 및 예약 안내 — 체험단 계열만 (전 테마)

  // 필수 삽입 키워드·해시태그. 저장은 # 없이, 표시할 때 붙인다(keywordHashtag).
  // 리치텍스트가 아니라 배열인 이유는 리턴 콘텐츠 제목 대조에 쓰기 위해서다.
  //
  // **제목 대조는 requiredKeywords만 본다.** 해시태그는 본문 태그 영역에 다는 값이라
  // 제목에 들어가지 않는 게 정상이고, 함께 검사하면 정상 작성자에게 "누락" 경고가
  // 상시 뜬다. 해시태그는 상세 페이지에 보여 주기만 한다.
  requiredKeywords: string[];
  requiredHashtags: string[];

  // 섹션 리치텍스트 위에 한 줄로 얹히는 요약값. 본문에 문장으로 섞여 있던 값을
  // 구조화한 것으로, 기자단 선정 알림톡의 치환 변수도 여기서 온다.
  //   paidArticleFee     → 원고료 섹션(benefitsBody) 위 · `#{원고료금액}`
  //   contentGuideSummary → 콘텐츠 가이드 섹션 위 · `#{가이드안내}`
  // paidArticleFee는 기자단 캠페인에서는 필수이고, 체험단·PRO에서는 「원고료 지급」을
  // 고른 캠페인에만 값이 있다(validatePaidArticleFee · paysManuscriptFee).
  paidArticleFee?: number; // 원 단위. 표시는 formatPaidArticleFee(fee).

  contentGuideSummary?: string;

  // 지도 위치 — 표시 여부는 showMap 토글이 정한다(테마 무관, 2026-08-13 결정).
  // 원시 Google Place ID(접두어 없이); buildMapEmbedSrc가 place_id: 를 붙인다.
  // showMap을 꺼도 값은 보존한다 — 다시 켤 때 Place ID를 다시 찾지 않아도 되게.
  showMap: boolean;
  mapQuery?: string;

  // 관리자가 자유롭게 정의한 추가 필드. 라벨·값은 이미 활성 로케일로 해석돼 있다
  // (toDomainCampaign). **표시 전용** — 어떤 판정·필터·치환도 이 값을 읽지 않는다.
  // 배열 순서 = 노출 순서이며 필수 항목 뒤에 이어 붙는다(사이에 끼어들지 않는다).
  extraSchedules: CampaignExtraScheduleView[]; // 사이드바 stat 박스 하단
  extraSections: CampaignExtraSectionView[]; // 본문 섹션 하단

  // 신청 폼 커스텀 정의 — **로케일 해석 전** 형태다(표시 필드와 다르다). 신청 폼이
  // 라벨·설명·선택지를 각각 해석하고, 답변에 선택지 문구를 {ko,en,vi}로 스냅샷한다.
  // 카드(목록·캐러셀)에 쓰는 **제공 내역 한 줄 요약**. benefitsBody 리치텍스트를
  // 평문으로 접은 값이라 파생 필드다(저장하지 않는다) — 매퍼가 만든다.
  // 카드에 소개(intro) 대신 이걸 쓴다: 사용자가 목록에서 가장 먼저 알고 싶은 것이
  // "뭘 받는지"라서다. 기자단 캠페인은 이 섹션이 「원고료」라 그 내용이 나온다.
  benefitsSummary: string;
  extraApplicationFields: ExtraApplicationField[];
  // 참여 확정 시점에 받는 추가 수집 필드. 같은 형태를 쓰되 묻는 시점이 다르다
  // (application-confirmation.ts 참고).
  extraConfirmationFields: ExtraApplicationField[];

  status: CampaignStatus;

  // Owner-controlled publish switch, orthogonal to status. Public only when
  // isVisible && status ∈ {active, closed}. New campaigns start hidden.
  isVisible: boolean;

  // null = 내부 자체 진행 (admin-created, no brand attached)
  brandId?: string;
}

export type CampaignBodyKey =
  | 'requirementsBody'
  | 'benefitsBody'
  | 'contentGuideBody'
  | 'linksBody'
  | 'noticeBody'
  | 'visitReservationBody';

export interface CampaignBodySection {
  key: CampaignBodyKey;
  label: string;
  // Hint text shown under the label in the admin form. Detail view ignores
  // this — the rendered body speaks for itself.
  help: string;
}

// Default 체험단 유의사항 — pre-populated when admin creates a new sponsorship
// or PRO campaign (isSponsorshipLike) and used by the seed script so demo data
// matches. Event campaigns get EVENT_NOTICE_DEFAULT_ITEMS (참여 확정 기한 한 줄).
// Single source of truth: imported by both src/components/CampaignForm.tsx
// (form seed) and prisma/seed.ts (DB seed).
export const SPONSORSHIP_NOTICE_DEFAULT_ITEMS: readonly string[] = [
  '체험은 신청한 인플루언서 본인만 참여 가능하며, 대리 체험은 불가능합니다.',
  '체험 3일 전 이후 취소는 불가하며, 노쇼 발생 시 패널티가 적용됩니다.',
  // 참여 확정 기한(2026-10-12 운영 결정). 판정은 isConfirmDeadlinePassed가 한다.
  '선정 후 체험 3일 전 23:59까지 참여 확정하지 않으면 자동 취소되며, 패널티가 적용됩니다.',
  '포스팅 기한을 지키지 않거나 미발행 시 협찬 상품 비용이 청구됩니다.',
  '게시물은 최소 1년간 유지해야 하며, 미유지 시 동일한 패널티가 적용됩니다.',
  '성의 있는 사진과 내용으로 포스팅해야 하며, 기준에 미달할 경우 재발행 요청이 있습니다.',
];

// 기자단 유의사항 기본값 (2026-08-13 담당부서 확정). 체험단 것과 문구가 다른 이유는
// 체험단 5개가 방문 체험을 전제하기 때문이다 — "체험", "노쇼", "협찬 상품 비용 청구"는
// 방문도 물품 제공도 없는 기자단 건에 그대로 쓸 수 없다.
// 약관성 문구라 법무 검토 대상이다(CLAUDE.md) — 임의로 고치지 않는다.
// SPONSORSHIP_NOTICE_DEFAULT_ITEMS와 같이 CampaignForm·prisma/seed.ts가 공유한다.
export const PAID_ARTICLE_NOTICE_DEFAULT_ITEMS: readonly string[] = [
  '본 캠페인은 선정된 인플루언서 본인만 참여 가능하며, 대리 진행은 불가합니다.',
  '제공된 가이드라인에 맞춰 작성해 주셔야 하며, 기준 미달 시 수정 또는 재발행 요청이 진행될 수 있습니다.',
  '작성된 포스팅은 최소 6개월간 삭제/비공개 전환 없이 유지해야 합니다.',
  '원고료 지급은 작성된 포스팅 검수 완료 후 안내된 일정에 맞춰 지급됩니다.',
];

// 캠페인 유형별 유의사항 기본값. 이벤트는 빈칸으로 시작한다(공통 문구가 없다).
// 이벤트 유의사항 기본값. 이벤트는 원래 빈 칸으로 시작했다 — 체험단 5개가 방문
// 체험·협찬 상품을 전제해 그대로 쓸 수 없어서다. 참여 확정 기한(2026-10-12)은 이벤트에도
// 걸리므로 그 한 줄만 둔다. 문구는 체험단 쪽과 같은 규칙이라 같은 문장을 쓴다.
export const EVENT_NOTICE_DEFAULT_ITEMS: readonly string[] = [
  '선정 후 체험 3일 전 23:59까지 참여 확정하지 않으면 자동 취소되며, 패널티가 적용됩니다.',
];

export function noticeDefaultItems(type: CampaignType): readonly string[] {
  if (isPaidArticle(type)) return PAID_ARTICLE_NOTICE_DEFAULT_ITEMS;
  if (isSponsorshipLike(type)) return SPONSORSHIP_NOTICE_DEFAULT_ITEMS;
  return EVENT_NOTICE_DEFAULT_ITEMS;
}

// Section list shown both on the campaign detail page (in order) and in the
// admin form. 2026-08-13 결정으로 두 타입의 순서가 같아졌다 — 차이는 두 가지뿐이다:
//   ① benefitsBody 라벨: 체험단 계열 "제공 내역" / 기자단 "원고료"
//   ② 방문 및 예약 안내: 체험단 계열만 (기자단은 업장을 방문하지 않는다)
//
// 방문 및 예약 안내가 **테마가 아니라 유형**으로 갈리는 게 이번 변경의 핵심이다.
// 예전엔 맛집·마사지·쇼핑 테마면 유형 무관으로 붙어서, 기자단 캠페인에 테마만 맛집이면
// 방문 안내가 붙는 모순이 있었다(신청 폼은 같은 캠페인을 "방문 없음"으로 취급).
// 지도(mapQuery)도 같은 테마 게이트를 쓰고 있었는데, 이제 Campaign.showMap 토글로
// 관리자가 직접 정한다 — 그래서 themeHasVenueInfo는 제거됐다.
//
// 소개(intro)와 필수 삽입 키워드(requiredKeywords)는 본문 섹션이 아니라 별도 필드다.
// 상세 페이지에서 소개는 맨 앞, 키워드는 linksBody 바로 앞에 렌더된다.
export function getCampaignBodySections(type: CampaignType): CampaignBodySection[] {
  const paid = isPaidArticle(type);
  const sections: CampaignBodySection[] = [
    paid
      ? {
          key: 'benefitsBody',
          label: '원고료',
          help: '원고 분량별 단가, 지급 조건 등을 작성해주세요.',
        }
      : {
          key: 'benefitsBody',
          label: '제공 내역',
          help: '캠페인 선정 시 제공되는 항목을 작성해주세요.',
        },
    {
      key: 'requirementsBody',
      label: '신청 조건',
      help: '인플루언서가 충족해야 하는 자격 요건을 작성해주세요.',
    },
  ];

  // 체험단 계열(체험단·PRO·이벤트)만 — 전 테마 공통이다.
  if (!paid) {
    sections.push({
      key: 'visitReservationBody',
      label: '방문 및 예약 안내',
      help: '방문 방법·예약 절차·운영 시간 등 이용 안내를 작성해주세요.',
    });
  }

  sections.push(
    {
      key: 'contentGuideBody',
      label: '콘텐츠 가이드',
      help: paid
        ? '원고 형식·분량·일정 등 상세 가이드입니다.'
        : '제출 콘텐츠의 형식·분량·일정 등 상세 가이드입니다.',
    },
    {
      key: 'linksBody',
      label: '필수 삽입 링크',
      help: '콘텐츠에 반드시 삽입해야 하는 링크를 정리해주세요.',
    },
    {
      key: 'noticeBody',
      label: '유의사항',
      help: '유형별 기본 문구가 자동으로 채워집니다 — 필요한 부분만 고쳐 쓰세요.',
    },
  );

  return sections;
}
