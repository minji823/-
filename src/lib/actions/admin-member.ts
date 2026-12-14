'use server';

import { revalidateAdminArea } from '@/lib/actions/revalidate';
import { recordMemberAudit } from '@/lib/audit/member-audit';
import { requireAdmin } from '@/lib/auth';
import { REASON_MAX_LENGTH, tooLongMessage } from '@/lib/domain';
import { errorKind } from '@/lib/error-kind';
import { prisma } from '@/lib/prisma';

export type AdminMemberActionResult = { ok: true } | { ok: false; error: string };

// 관리자 전용 회원 메모. 사용자에게는 절대 노출되지 않는다 (enable_rls.sql
// column REVOKE + SessionProfile DTO). 빈 문자열이면 null로 저장해 "메모 없음"과
// 구분한다.
export async function updateMemberAdminMemoAction(input: {
  profileId: string;
  memo: string;
}): Promise<AdminMemberActionResult> {
  const actor = await requireAdmin();

  const target = await prisma.profile.findUnique({
    where: { id: input.profileId },
    select: { id: true, adminMemo: true },
  });
  if (!target) {
    return { ok: false, error: '회원을 찾을 수 없습니다.' };
  }

  const memo = input.memo.trim();
  if (memo.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('회원 메모', REASON_MAX_LENGTH) };
  }
  const nextMemo = memo.length > 0 ? memo : null;
  if (nextMemo === (target.adminMemo ?? null)) {
    // 변경 없음 — 이력만 쌓이는 것을 막는다.
    return { ok: true };
  }

  await prisma.profile.update({
    where: { id: input.profileId },
    data: { adminMemo: nextMemo },
  });

  await recordMemberAudit({
    profileId: input.profileId,
    actor: { id: actor.id, name: actor.name },
    action: 'memo_update',
    detail: { before: target.adminMemo ?? null, after: nextMemo },
  }).catch((e) => console.error('[admin-member] memo audit failed', errorKind(e)));

  await revalidateAdminArea();
  return { ok: true };
}

// 블랙리스트 등록/해제. 표시용 플래그일 뿐 로그인·신청을 시스템적으로 막지
// 않는다 (운영자가 수동 판단). 등록 시 사유는 필수.
export async function setMemberBlacklistAction(input: {
  profileId: string;
  blacklisted: boolean;
  reason?: string;
}): Promise<AdminMemberActionResult> {
  const actor = await requireAdmin();

  const target = await prisma.profile.findUnique({
    where: { id: input.profileId },
    select: { id: true, blacklistReason: true },
  });
  if (!target) {
    return { ok: false, error: '회원을 찾을 수 없습니다.' };
  }

  if (input.blacklisted) {
    const reason = (input.reason ?? '').trim();
    if (!reason) {
      return { ok: false, error: '블랙리스트 사유를 입력해주세요.' };
    }
    if (reason.length > REASON_MAX_LENGTH) {
      return { ok: false, error: tooLongMessage('블랙리스트 사유', REASON_MAX_LENGTH) };
    }
    await prisma.profile.update({
      where: { id: input.profileId },
      data: { blacklistedAt: new Date(), blacklistReason: reason },
    });
    await recordMemberAudit({
      profileId: input.profileId,
      actor: { id: actor.id, name: actor.name },
      action: 'blacklist_add',
      detail: { reason },
    }).catch((e) => console.error('[admin-member] blacklist audit failed', errorKind(e)));
  } else {
    await prisma.profile.update({
      where: { id: input.profileId },
      data: { blacklistedAt: null, blacklistReason: null },
    });
    await recordMemberAudit({
      profileId: input.profileId,
      actor: { id: actor.id, name: actor.name },
      action: 'blacklist_remove',
      detail: { previousReason: target.blacklistReason ?? null },
    }).catch((e) => console.error('[admin-member] blacklist audit failed', errorKind(e)));
  }

  await revalidateAdminArea();
  return { ok: true };
}
