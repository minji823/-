'use server';

import { requireProfile } from '@/lib/auth';
import { validateNaverBlogUrl, type NaverBlogCheck } from '@/lib/naver-blog';
import { normalizeSocialUrl } from '@/lib/social/url';

// 클라이언트 폼(신청/내 정보)이 입력 중 인라인 검증용으로 호출. 로그인 사용자만.
// 실제 차단(hard gate)은 제출 액션(applyToCampaignAction / updateMyProfileAction)이
// 서버에서 다시 수행한다 — 이 액션은 표시 전용.
export async function checkNaverBlogAction(url: string): Promise<NaverBlogCheck> {
  await requireProfile();
  // 제출 액션과 같은 정규화를 거쳐야 미리보기와 저장 결과가 어긋나지 않는다.
  return validateNaverBlogUrl(normalizeSocialUrl(url));
}
