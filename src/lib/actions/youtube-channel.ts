'use server';

import { requireProfile } from '@/lib/auth';
import { validateYouTubeChannel, type YouTubeChannelCheck } from '@/lib/social/youtube-channel';

// 클라이언트 폼(내 정보)이 입력 중 인라인 검증용으로 호출. 로그인 사용자만.
// 실제 차단(hard gate)은 제출 액션(updateMyProfileAction)이 서버에서 다시
// 수행한다 — 이 액션은 표시 전용.
export async function checkYouTubeChannelAction(url: string): Promise<YouTubeChannelCheck> {
  await requireProfile();
  return validateYouTubeChannel(url);
}
