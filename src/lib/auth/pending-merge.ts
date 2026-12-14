import type { User } from '@supabase/supabase-js';

import { normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';

// 카카오 가입 번호가 기존 계정과 겹쳤을 때 콜백이 app_metadata에 남기는 표식.
// 이 값이 실제 계정을 가리키는 동안 그 사용자는 "통합 결정 대기" 상태다.
//
// **반드시 app_metadata여야 한다.** 이 번호가 통합 대상, 즉 카카오 identity를 넘겨받을
// 계정을 정한다. user_metadata는 사용자가 브라우저에서 supabase.auth.updateUser로
// 직접 쓸 수 있어서, 거기 두면 남의 번호를 적고 통합 액션을 불러 그 계정에 자기
// 카카오 로그인을 붙이는 계정 탈취가 된다. app_metadata는 secret key(admin API)로만
// 쓸 수 있고, 콜백은 카카오 API가 돌려준 번호만 여기에 적는다.
export const PENDING_MERGE_KEY = 'pending_merge_phone';

export function readPendingMergePhone(user: User | null): string {
  const raw = user?.app_metadata?.[PENDING_MERGE_KEY];
  return typeof raw === 'string' ? normalizePhone(raw) : '';
}

// 통합 대상(그 번호를 이미 쓰고 있는 기존 계정)을 찾는다. 표식이 없거나 대상이
// 사라졌으면 null — 그때는 통합 결정이 필요 없는 평범한 가입이다.
//
// 온보딩 화면·통합 액션·온보딩 완료 액션이 **같은 판정**을 써야 한다. 화면에서
// 새 계정 선택지를 없애도 completeOnboardingAction을 직접 호출하면 그만이므로,
// 서버 액션 쪽에서도 이 함수로 다시 막는다 (CLAUDE.md §권한 체크는 서버 코드가
// 1차 방어선).
export async function findPendingMergeTarget(
  user: User | null,
  selfId: string,
): Promise<{ id: string } | null> {
  const phone = readPendingMergePhone(user);
  if (!phone) return null;
  return prisma.profile.findFirst({
    where: { phone, deletedAt: null, NOT: { id: selfId } },
    select: { id: true },
  });
}
