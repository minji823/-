import type { Prisma } from '@prisma/client';

// Sort rules for the two applicant lists — /admin/applications (cross-campaign,
// paginated) and /admin/applicants/[campaignId] (one campaign, all rows). Both
// read `?sort=` and order on the server, so the option set, the default and the
// orderBy live here once.
//
// Runtime-free (type-only Prisma import) so the client views can import the
// labels and the allow-list without pulling the query layer into the bundle.

export type ApplicationSort =
  | 'applied_desc'
  | 'applied_asc'
  | 'visit_asc'
  | 'visit_desc'
  | 'due_asc'
  | 'due_desc';

export const APPLICATION_SORTS: readonly ApplicationSort[] = [
  'applied_desc',
  'applied_asc',
  'visit_asc',
  'visit_desc',
  'due_asc',
  'due_desc',
];

// 기존 동작(신청일 최신순)이 그대로 기본값이다. 기본값일 때는 ?sort=를 URL에서
// 빼므로, 정렬을 건드리지 않은 링크는 지금까지와 똑같이 생긴다.
export const DEFAULT_APPLICATION_SORT: ApplicationSort = 'applied_desc';

// 정렬이 걸리는 세 칼럼. 헤더 토글이 "지금 어느 칼럼이 활성인지"를 이 키로 본다.
// `due`는 리턴 콘텐츠 마감(contentDueAt)이고, 후기 제출 칼럼 헤더가 그 축을 맡는다.
export type ApplicationSortColumn = 'applied' | 'visit' | 'due';
export type SortDirection = 'asc' | 'desc';

// `${칼럼}_${방향}`이라는 형태 자체가 규약이라 축이 늘어도 분기를 더하지 않는다 —
// 값 하나를 빠뜨려 조용히 엉뚱한 칼럼으로 떨어지는 일이 없다.
export function sortColumn(sort: ApplicationSort): ApplicationSortColumn {
  return sort.slice(0, sort.lastIndexOf('_')) as ApplicationSortColumn;
}

export function sortDirection(sort: ApplicationSort): SortDirection {
  return sort.endsWith('_asc') ? 'asc' : 'desc';
}

export function toSort(column: ApplicationSortColumn, direction: SortDirection): ApplicationSort {
  return `${column}_${direction}`;
}

// 비활성 칼럼을 처음 누를 때의 방향. 이용일·리턴 마감은 임박한 순, 신청일은 최신
// 순이 각각 "그 칼럼으로 정렬한다"고 할 때 원하는 것이다.
export function defaultDirectionFor(column: ApplicationSortColumn): SortDirection {
  return column === 'applied' ? 'desc' : 'asc';
}

// 헤더 클릭 한 번의 결과: 활성 칼럼이면 방향만 뒤집고, 아니면 그 칼럼의 기본
// 방향으로 넘어간다.
export function nextSort(current: ApplicationSort, column: ApplicationSortColumn): ApplicationSort {
  if (sortColumn(current) !== column) return toSort(column, defaultDirectionFor(column));
  return toSort(column, sortDirection(current) === 'asc' ? 'desc' : 'asc');
}

// visitDate는 같은 날짜가 대량으로 겹친다. 동률 순서가 요청마다 달라지면
// skip/take 페이지네이션에서 같은 행이 두 페이지에 나오거나 아예 빠지므로,
// 유일값(id)까지 붙여 순서를 완전히 고정한다. contentDueAt은 visitDate에서
// 결정적으로 파생되므로 동률이 더 심하다 — 같은 캠페인 건이 통째로 겹친다.
//
// 마감이 없는 건(확정 전·종료 건)은 NULL이라 마감일 정렬에서 항상 마지막으로
// 민다. Postgres 기본값이 asc=NULLS LAST / desc=NULLS FIRST여서 내림차순에서
// 뒤집히므로 양방향 모두 nulls를 명시해야 한다(캠페인 목록의 마감일 정렬과 같다).
export function buildApplicationOrderBy(
  sort: ApplicationSort,
): Prisma.ApplicationOrderByWithRelationInput[] {
  switch (sort) {
    case 'visit_asc':
      return [{ visitDate: 'asc' }, { appliedAt: 'desc' }, { id: 'asc' }];
    case 'visit_desc':
      return [{ visitDate: 'desc' }, { appliedAt: 'desc' }, { id: 'asc' }];
    case 'due_asc':
      return [{ contentDueAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
    case 'due_desc':
      return [{ contentDueAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }];
    case 'applied_asc':
      return [{ appliedAt: 'asc' }, { id: 'asc' }];
    case 'applied_desc':
      return [{ appliedAt: 'desc' }, { id: 'asc' }];
  }
}

// 표 위에 띄우는 현재 정렬 문구. 이용일 칼럼 라벨은 화면마다 다르므로(캠페인별
// 화면은 그 캠페인 타입의 `이용 희망일`/`컨텐츠 발행 가능일`) 인자로 받는다.
export function applicationSortLabel(sort: ApplicationSort, visitLabel: string): string {
  switch (sort) {
    case 'visit_asc':
      return `${visitLabel} 빠른순`;
    case 'visit_desc':
      return `${visitLabel} 늦은순`;
    // 후기 제출 칼럼 헤더가 거는 축. 라벨은 `마감일`이다 — 칼럼 이름(후기 제출)을
    // 그대로 쓰면 제출 시각순으로 읽힌다.
    case 'due_asc':
      return '마감일 빠른순';
    case 'due_desc':
      return '마감일 늦은순';
    case 'applied_asc':
      return '신청일 오래된순';
    case 'applied_desc':
      return '신청일 최신순';
  }
}
