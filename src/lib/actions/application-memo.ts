'use server';

import { requireAdmin } from '@/lib/auth';
import { APPLICATION_ADMIN_MEMO_MAX_LENGTH } from '@/lib/domain';
import { prisma } from '@/lib/prisma';

import { revalidateAdminArea } from './revalidate';

export type ApplicationMemoResult = { ok: true } | { ok: false; error: string };

// 지원건별 운영자 메모. 회원 메모(updateMemberAdminMemoAction)의 지원건 판이다 —
// "이 사람은 연락이 잘 된다"와 "이 건은 업체와 날짜를 따로 협의했다"는 축이 다르다.
//
// **requireAdminOrBrand가 아니라 requireAdmin이다.** 이 다이얼로그는 입점사도 열지만
// 메모는 관리자 전용이다(확정 정보와 같은 기준 — 내부 판단이 적히는 자리다). 화면에서
// 감추는 것만으로는 부족하고 서버가 1차 방어선이므로 여기서 역할을 좁힌다.
//
// 감사 로그를 남기지 않는다 — 회원 메모는 블랙리스트와 한 화면에 있어 회원 단위 감사
// 원장(recordMemberAudit)에 함께 실었지만, 지원건에는 그 원장이 없다. 변경 이력
// (ApplicationChange)은 인플루언서에게도 보이는 값이라 내부 메모를 실을 자리가 아니다.
export async function updateApplicationAdminMemoAction(input: {
  applicationId: string;
  memo: string;
}): Promise<ApplicationMemoResult> {
  await requireAdmin();

  const memo = input.memo.trim();
  if (memo.length > APPLICATION_ADMIN_MEMO_MAX_LENGTH) {
    return {
      ok: false,
      error: `메모는 ${APPLICATION_ADMIN_MEMO_MAX_LENGTH}자 이내로 입력해주세요.`,
    };
  }

  const target = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: { id: true, adminMemo: true },
  });
  if (!target) return { ok: false, error: '신청을 찾을 수 없습니다.' };

  // 빈 값은 null로 — "지웠다"와 "빈 문자열을 넣었다"가 갈리면 화면·쿼리가 둘 다 처리해야 한다.
  const nextMemo = memo.length > 0 ? memo : null;
  if (nextMemo === (target.adminMemo ?? null)) return { ok: true };

  await prisma.application.update({
    where: { id: input.applicationId },
    data: { adminMemo: nextMemo },
  });

  await revalidateAdminArea();
  return { ok: true };
}
