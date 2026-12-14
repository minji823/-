// 공개 캠페인 목록(/campaigns/*, /cities/*, /search)의 필터 탭과 정렬 드롭다운은
// **URL 쿼리(?type/?city/?theme/?sort)가 단일 진실**이다. CampaignBrowser는 선택을
// 로컬 state로 들고 있지 않고 매 렌더 URL에서 다시 읽는다 — 그래서 새로고침·뒤로가기·
// 링크 공유 어느 경로로 들어와도 화면이 URL과 어긋날 수 없다.
//
// 예전에는 서버가 URL을 읽어 초기값만 내려주고 클라이언트가 그 값을 useState에 복사해
// 썼는데, 그러면 진실이 두 벌(URL / state)이 되어 마운트 이후 둘이 갈릴 수 있었다
// (뒤로가기로 돌아오면 주소창엔 필터가 있는데 화면은 '전체'로 초기화되는 식).
//
// 쓰기는 setQueryParams(history.replaceState) — 서버 컴포넌트를 다시 돌리지 않고
// 주소만 바꾸며, Next가 replaceState를 패치해 두어 useSearchParams가 같이 갱신된다.
//
// 'use client' 없는 순수 모듈이라 서버·클라이언트 양쪽에서 그대로 import한다.
import {
  CAMPAIGN_TYPES,
  CITIES,
  THEMES,
  type CampaignType,
  type City,
  type Theme,
} from '@/lib/domain';

// 읽는 자리가 둘이라 양쪽 형태를 다 받는다: 서버 컴포넌트의 `searchParams`는
// string | string[] | undefined, 클라이언트의 `URLSearchParams.get()`은 string | null.
// 같은 키가 두 번 오면 첫 값만 본다.
type RawParam = string | string[] | null | undefined;

export type CampaignFilterSearchParams = {
  type?: RawParam;
  city?: RawParam;
  theme?: RawParam;
  sort?: RawParam;
};

function firstValue(raw: RawParam): string | undefined {
  return (Array.isArray(raw) ? raw[0] : raw) ?? undefined;
}

// 손으로 고친 URL(?city=nowhere)은 에러가 아니라 '전체'로 떨어뜨린다.
export function readFilterParam<T extends string>(raw: RawParam, allowed: readonly T[]): T | 'all' {
  const value = firstValue(raw);
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : 'all';
}

// 목록 정렬 축. 'latest'(생성 최신순)가 기본이라 URL에는 남기지 않는다.
// 어드민 목록의 CampaignSort('default'|'deadline_asc'|'deadline_desc')와 합치지 않는
// 이유: 값 집합도 기본값도 다르고, 저쪽은 Prisma orderBy로 서버가 세우는 반면 이쪽은
// 이미 받아 둔 배열을 클라이언트가 다시 세운다.
export const CAMPAIGN_SORTS = ['latest', 'deadline'] as const;
export type CampaignSort = (typeof CAMPAIGN_SORTS)[number];

export const DEFAULT_CAMPAIGN_SORT: CampaignSort = 'latest';

// readFilterParam과 달리 미스가 '전체'가 아니라 기본 정렬로 떨어진다 — 정렬에는
// "축 없음"이 없기 때문이다.
export function readSortParam(raw: RawParam): CampaignSort {
  const value = firstValue(raw);
  return (CAMPAIGN_SORTS as readonly string[]).includes(value ?? '')
    ? (value as CampaignSort)
    : DEFAULT_CAMPAIGN_SORT;
}

// URL 한 벌을 화면이 쓰는 형태로. 서버 컴포넌트의 searchParams 객체와 클라이언트의
// URLSearchParams 둘 다 이 함수를 거치므로 **검증 규칙이 한 벌로 유지된다**.
export function readCampaignFilters(searchParams: CampaignFilterSearchParams) {
  return {
    campaignType: readFilterParam<CampaignType>(searchParams.type, CAMPAIGN_TYPES),
    city: readFilterParam<City>(searchParams.city, CITIES),
    theme: readFilterParam<Theme>(searchParams.theme, THEMES),
    sort: readSortParam(searchParams.sort),
  };
}

// 클라이언트에서 useSearchParams()가 준 값을 같은 규칙으로 읽는다.
export function campaignFiltersFromSearchParams(params: URLSearchParams) {
  return readCampaignFilters({
    type: params.get('type'),
    city: params.get('city'),
    theme: params.get('theme'),
    sort: params.get('sort'),
  });
}
