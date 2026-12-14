'use server';

import type { FaqGuideCategory } from '@/lib/domain';
import { getFaqGuide } from '@/lib/queries/faqs';

export type FaqGuideResult = { ok: true; categories: FaqGuideCategory[] } | { ok: false };

// 메인페이지 「캠페인 허브 이용 안내」 위젯이 열릴 때 부르는 읽기 전용 액션.
// 고객센터 FAQ 페이지처럼 로그인 없이 누구나 보는 공개 데이터라 권한 가드가 없다 —
// getFaqGuide가 공개(isPublished) 질문만 담고, 질문·답변 외의 필드는 싣지 않는다.
// 위젯이 헤더(모든 페이지 공용 레이아웃)에 있어 페이지 렌더 때 미리 싣지 않고,
// 열 때 가져와 메인페이지 첫 응답을 무겁게 하지 않는다.
export async function getFaqGuideAction(): Promise<FaqGuideResult> {
  try {
    return { ok: true, categories: await getFaqGuide() };
  } catch (err) {
    console.error('[faq-guide] load failed', err);
    return { ok: false };
  }
}
