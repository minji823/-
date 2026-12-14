// FAQ 도메인 모델. answer는 BlockNote block JSON. sortOrder 낮은 항목이 먼저.

export interface Faq {
  id: string;
  question: string;
  // BlockNote block JSON. Stored as JSONB in Postgres.
  answer: unknown;
  sortOrder: number;
  isPublished: boolean;
  // 이용 안내 위젯의 대분류. null이면 위젯에서 '기타'로 묶인다.
  categoryId: string | null;
  createdAt: string;
  updatedAt: string;
}

// FAQ 대분류 — 메인페이지 「캠페인 허브 이용 안내」 위젯 첫 화면의 버튼 목록.
// 위젯은 사이트 언어와 관계없이 한국어로만 보여 주므로(2026-11-30 운영 결정)
// 이름도 한국어 한 칸뿐이다.
export interface FaqCategory {
  id: string;
  name: string;
  sortOrder: number;
  // 이 대분류에 묶인 질문 수(비공개 포함). 어드민 목록 표시용.
  faqCount: number;
}

// 대분류를 정하지 않은 질문을 위젯에서 묶어 보여 주는 이름. 항상 맨 아래.
export const FAQ_GUIDE_ETC_LABEL = '기타';

// 피그마 시안 순서의 기본 대분류. 마이그레이션에는 데이터 INSERT를 넣지 않으므로
// 어드민 대분류 관리의 「기본 대분류 만들기」 버튼으로 만든다.
export const DEFAULT_FAQ_CATEGORY_NAMES = [
  '콘텐츠 제출',
  '캠페인 참여',
  '일정 변경·취소',
  '리턴 제출',
] as const;

// 위젯 응답 DTO. 공개 상태인 질문만 담고, 답변은 서버에서 HTML로 직렬화해 둔다
// (BlockNote 직렬화가 서버 전용이라 클라이언트 위젯이 바로 그릴 수 있게).
export interface FaqGuideQuestion {
  id: string;
  question: string;
  answerHtml: string;
}

export interface FaqGuideCategory {
  // 대분류 id. '기타' 묶음은 'etc'.
  key: string;
  name: string;
  questions: FaqGuideQuestion[];
}
