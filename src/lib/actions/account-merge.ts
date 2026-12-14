'use server';

import { redirect } from 'next/navigation';

import { getCurrentAuthUser, requireProfile } from '@/lib/auth';
import { discardFreshOAuthSession } from '@/lib/auth/fresh-oauth';
import { findPendingMergeTarget } from '@/lib/auth/pending-merge';
import { prisma } from '@/lib/prisma';

// 성공 시 /login으로 redirect(throw)하므로 반환은 실패만.
export type MergeResult = { ok: false; error: string };

// 카카오로 새로 로그인했으나 그 번호로 이미 일반(이메일) 계정이 있는 경우, 임시
// 카카오 계정을 기존 계정에 "통합"한다. Supabase는 두 유저 병합/identity 이동
// API가 없어 auth.identities.user_id를 직접 옮긴다(Prisma 슈퍼유저). 이후 카카오
// 로그인은 기존 계정으로 귀속되고, 임시 카카오 계정은 삭제한다.
// 전화번호 재인증은 생략 — 통합 대상 번호는 콜백이 카카오 API에서 받아 app_metadata에
// 적은 값(사용자가 쓸 수 없음, lib/auth/pending-merge.ts)이고 기존 계정 번호와
// 일치하므로 동일인 증명이 성립.
export async function mergeKakaoIntoExistingAction(): Promise<MergeResult> {
  const me = await requireProfile();
  // 통합은 "가입이 성립하지 않은" 임시 카카오 계정에만 열린다. 아래에서 이 계정을
  // 삭제하므로, 온보딩을 마친 실계정이 어떤 경로로든 여기 닿으면 안 된다.
  if (me.onboarded) {
    return { ok: false, error: '통합할 수 없는 계정입니다.' };
  }
  const authUser = await getCurrentAuthUser();
  const target = await findPendingMergeTarget(authUser, me.id);
  if (!target) {
    return { ok: false, error: '해당 번호로 가입된 계정을 찾을 수 없습니다.' };
  }

  try {
    // 카카오 identity를 임시 계정 → 기존 계정으로 이동.
    await prisma.$executeRaw`
      UPDATE auth.identities SET user_id = ${target.id}::uuid, updated_at = now()
      WHERE user_id = ${me.id}::uuid AND provider = 'kakao'
    `;
    // 기존 계정의 provider 목록에 'kakao' 추가(중복 제거) — GoTrue 인식용.
    await prisma.$executeRaw`
      UPDATE auth.users
      SET raw_app_meta_data = jsonb_set(
        coalesce(raw_app_meta_data, '{}'::jsonb),
        '{providers}',
        (SELECT to_jsonb(array(SELECT DISTINCT jsonb_array_elements_text(
          coalesce(raw_app_meta_data->'providers', '[]'::jsonb) || '["kakao"]'::jsonb
        ))))
      )
      WHERE id = ${target.id}::uuid
    `;
  } catch (e) {
    console.error('[account-merge] identity move failed', { targetId: target.id, error: e });
    return { ok: false, error: '계정 통합에 실패했습니다. 잠시 후 다시 시도해주세요.' };
  }

  // 임시 카카오 계정 정리 + 로그아웃. 현재 세션은 곧 삭제될 계정 것이라 무효다.
  await discardFreshOAuthSession(me.id);
  redirect('/login?merged=1');
}

// 통합 화면에서 "취소" — 이 번호로는 새 계정을 만들 수 없으므로(한 사람 두 계정이
// 되면 매너 온도·24시간 재가입 제한을 우회하는 통로가 된다) 선택지는 통합 아니면
// 취소뿐이다. 취소는 방금 만들어진 임시 카카오 계정을 남기지 않고 즉시 되돌린다.
//
// **누르지 않고 그냥 이탈하면 계정은 남는다 — 의도한 것이다.** 시간 기반 수거는 두지
// 않기로 했다(docs/architecture.md 「orphan profile 점검」): 통합을 미룬 사람이 나중에
// 카카오로 다시 로그인해 이어서 결정할 수 있어야 하고, 그동안 그 계정은
// requireOnboarded로 열람 외 모든 기능이 막혀 있다.
export async function abandonKakaoMergeAction(): Promise<MergeResult> {
  const me = await requireProfile();
  // 온보딩을 마친 계정은 "가입이 성립하지 않은 임시 계정"이 아니다 — 삭제 금지.
  if (me.onboarded) {
    return { ok: false, error: '취소할 수 없는 계정입니다.' };
  }
  await discardFreshOAuthSession(me.id);
  redirect('/login?merge_canceled=1');
}
