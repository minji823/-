'use server';

import { requireProfile } from '@/lib/auth';
import { clearPhoneVerifications, isPhoneVerified } from '@/lib/auth/phone-verification';
import { prisma } from '@/lib/prisma';
import { createSupabaseSecretClient } from '@/lib/supabase/server';

export type WithdrawResult = { ok: true } | { ok: false; error: string };

// 회원 탈퇴 (soft delete). 개인정보는 어드민이 계속 열람할 수 있게 profile row는
// 남기되, 로그인은 auth.users 삭제로 차단한다. 라이브 email/phone은 tombstone
// 처리해 UNIQUE 제약을 풀어 (24시간 후) 동일 번호 재가입을 가능하게 하고,
// 원본은 deletedEmail/deletedPhone에 아카이브해 어드민 화면에 표시한다.
export async function withdrawMyAccountAction(): Promise<WithdrawResult> {
  const profile = await requireProfile();

  // 공개 셀프 가입은 인플루언서뿐 → 셀프 탈퇴도 인플루언서만. admin/brand
  // 계정은 운영상 별도로 처리한다.
  if (profile.role !== 'influencer') {
    return { ok: false, error: '이 계정은 직접 탈퇴할 수 없습니다. 관리자에게 문의해주세요.' };
  }
  if (profile.deletedAt) {
    return { ok: false, error: '이미 탈퇴 처리된 계정입니다.' };
  }

  // 되돌릴 수 없는 조작(auth.users 삭제 + 24시간 재가입 제한)이라 본인 확인을
  // 요구한다. 번호가 없으면 인증을 건너뛰지 않고 막는다 — 여기에 우회로를 열면
  // 그게 곧 탈퇴의 우회로다. 가입은 OTP 필수이고 카카오도 phone_number 필수
  // 동의라 실제로는 도달하지 않는 상태다.
  if (!profile.phone) {
    return {
      ok: false,
      error: '등록된 전화번호가 없어 본인 인증을 할 수 없습니다. 1:1 문의로 요청해주세요.',
    };
  }
  // 클라이언트의 "인증됨" state는 근거가 아니다 — 최근 5분 내 verified row를
  // 서버가 다시 확인한다.
  if (!(await isPhoneVerified(profile.phone))) {
    return { ok: false, error: '휴대폰 인증을 먼저 완료해주세요.' };
  }

  const tombstoneEmail = `withdrawn-${profile.id}@deleted.campaignhub.local`;

  // 1) profile tombstone — 원본을 아카이브로 옮기고 라이브 컬럼은 tombstone.
  //    contactEmail은 건드리지 않는다: email/phone을 비우는 이유는 UNIQUE 제약을
  //    풀어 재가입을 열어주기 위해서인데 거기엔 제약이 없고, 어드민 열람용으로
  //    남기는 것은 deletedEmail과 같은 취지다.
  await prisma.profile.update({
    where: { id: profile.id },
    data: {
      deletedAt: new Date(),
      deletedEmail: profile.email,
      deletedPhone: profile.phone,
      email: tombstoneEmail,
      phone: null,
    },
  });

  // 2) auth.users 삭제 — 로그인 차단 + auth 쪽 email/phone 해제. profiles엔
  //    auth.users로의 FK가 없어 이 row는 남는다(어드민 열람 유지).
  const supabase = createSupabaseSecretClient();
  const { error } = await supabase.auth.admin.deleteUser(profile.id);
  if (error) {
    // auth 삭제 실패 시 tombstone 롤백 — 로그인은 되는데 개인정보만 지워진
    // 어정쩡한 상태를 막는다.
    await prisma.profile.update({
      where: { id: profile.id },
      data: {
        deletedAt: null,
        deletedEmail: null,
        deletedPhone: null,
        email: profile.email,
        phone: profile.phone,
      },
    });
    console.error('[withdraw] auth deleteUser failed', { userId: profile.id });
    return { ok: false, error: '탈퇴 처리에 실패했습니다. 잠시 후 다시 시도해주세요.' };
  }

  // 3) 블로그 소유권 인증 해제 — 탈퇴하면 인증이 바로 풀려, 재가입한 본인이나
  //    다른 회원이 같은 블로그를 다시 인증할 수 있어야 한다. auth 삭제가 끝난
  //    뒤에 지워야 위 롤백 경로에서 인증만 날아가지 않는다. 실패해도 탈퇴는
  //    이미 확정됐고, 점유 검사가 탈퇴 계정의 레코드를 무시하므로 결과는 같다.
  await prisma.blogOwnership
    .deleteMany({ where: { influencerId: profile.id } })
    .catch(() => console.error('[withdraw] blog ownership cleanup failed', { userId: profile.id }));

  // 모두 성공한 뒤에만 소진 — 위 롤백 경로에서 인증만 날아가지 않게. 이 호출은
  // 해당 번호의 발급 이력을 비워 24h 5회 카운터도 리셋하지만, isRejoinBlocked가
  // deletedPhone 기준 24시간 재가입을 막으므로 무해하다.
  await clearPhoneVerifications(profile.phone).catch(() => undefined);

  return { ok: true };
}
