import type { ReturnContent as DbReturnContent, ReturnContentHistory } from '@prisma/client';

import {
  parseReturnDocuments,
  parseReturnLinks,
  parseReturnMedia,
  type ReturnContent,
  type ReturnContentAttempt,
} from '@/lib/domain';

// ReturnContent DTO 조립을 한 곳에 모은다. 마이페이지(목록·상세)와 어드민
// 지원자 뷰가 각자 매핑하고 있어, 필드가 늘 때마다 세 곳을 따로 고쳐야 했다.
//
// 이력을 함께 받는다 — `attempt`(현재 제출이 몇 번째인지)가 이력 건수에서 나오고,
// 재제출 여부 표시도 이 값 하나로 갈린다.

function toAttempt(row: ReturnContentHistory): ReturnContentAttempt {
  return {
    id: row.id,
    attempt: row.attempt,
    links: parseReturnLinks(row.links),
    documents: parseReturnDocuments(row.documents),
    media: parseReturnMedia(row.media),
    submittedAt: row.submittedAt.toISOString(),
    reviewStatus: row.reviewStatus,
    reviewNote: row.reviewNote ?? undefined,
    reviewedAt: row.reviewedAt?.toISOString(),
  };
}

export function toReturnContentView(
  row: DbReturnContent | null | undefined,
  history: ReturnContentHistory[] = [],
): ReturnContent | undefined {
  if (!row) return undefined;
  // 이력이 최신순으로 오지 않는 호출부가 있어도 화면 순서가 흔들리지 않게 한 번 더 정렬한다.
  const sorted = [...history].sort((a, b) => b.attempt - a.attempt);
  return {
    id: row.id,
    applicationId: row.applicationId,
    links: parseReturnLinks(row.links),
    submittedAt: row.submittedAt.toISOString(),
    editedAt: row.editedAt?.toISOString(),
    status: row.status,
    reviewNote: row.reviewNote ?? undefined,
    documents: parseReturnDocuments(row.documents),
    media: parseReturnMedia(row.media),
    // 이력에 없는 현재 제출이 마지막 차수다.
    attempt: sorted.length + 1,
    history: sorted.map(toAttempt),
  };
}
