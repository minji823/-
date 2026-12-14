// 공지사항 도메인 모델. body는 BlockNote block JSON (캠페인 body와 동일 포맷).
// pinned가 true인 항목이 목록 상단에 고정.

export interface Notice {
  id: string;
  title: string;
  // BlockNote block JSON. Stored as JSONB in Postgres.
  body: unknown;
  pinned: boolean;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}
