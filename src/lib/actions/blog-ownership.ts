'use server';

import { randomInt } from 'node:crypto';
import { revalidatePath } from 'next/cache';

import { requireProfile } from '@/lib/auth';
import { BLOG_OWNERSHIP_CODE_PREFIX, blogTextContainsCode, isBlogCodeExpired } from '@/lib/domain';
import { extractNaverBlogId, fetchNaverBlogPublicText } from '@/lib/naver-blog';
import { prisma } from '@/lib/prisma';

export type BlogOwnershipResult = { ok: true; code: string } | { ok: false; error: string };

export type VerifyBlogOwnershipResult = { ok: true } | { ok: false; error: string };

// 혼동되는 글자(0/O, 1/I 등) 제외한 코드 본문 생성.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateCode(): string {
  let body = '';
  for (let i = 0; i < 8; i++) body += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${BLOG_OWNERSHIP_CODE_PREFIX}${body}`;
}

// 1블로그-1소유자 검사. 탈퇴한 계정의 인증은 점유로 치지 않는다 — 탈퇴하면
// 인증이 풀려, 재가입한 본인이든 다른 회원이든 코드를 올려 다시 인증할 수 있어야
// 한다. 레코드는 탈퇴 시 지우지만(withdrawMyAccountAction) 그 삭제는 auth 삭제
// 뒤에 돌아 실패해도 탈퇴를 되돌리지 않으므로, 남은 행이 있어도 여기서 걸러낸다.
async function isBlogOwnedByAnother(blogId: string, influencerId: string): Promise<boolean> {
  const otherOwner = await prisma.blogOwnership.findFirst({
    where: {
      blogId,
      verifiedAt: { not: null },
      influencerId: { not: influencerId },
      influencer: { profile: { deletedAt: null } },
    },
    select: { id: true },
  });
  return otherOwner != null;
}

// 인증 코드 발급(또는 재발급). 본인 블로그 URL에서 blogId를 뽑고, 이미 다른
// 인플루언서가 소유권 인증한 블로그면 거부한다. 대기(verifiedAt=null) 레코드를
// upsert하고 코드를 돌려준다. 이미 인증 완료된 본인 건이면 그대로 알린다.
export async function issueBlogOwnershipCodeAction(): Promise<BlogOwnershipResult> {
  const profile = await requireProfile();
  if (profile.role !== 'influencer') {
    return { ok: false, error: '인플루언서 계정만 사용할 수 있습니다.' };
  }

  const influencer = await prisma.influencer.findUnique({
    where: { id: profile.id },
    select: { blogUrl: true },
  });
  if (!influencer?.blogUrl) {
    return { ok: false, error: '먼저 네이버 블로그 URL을 저장해주세요.' };
  }
  const blogId = extractNaverBlogId(influencer.blogUrl);
  if (!blogId) {
    return { ok: false, error: '네이버 블로그 URL이 아닙니다.' };
  }

  const existing = await prisma.blogOwnership.findUnique({ where: { influencerId: profile.id } });
  if (existing?.verifiedAt && existing.blogId === blogId) {
    return { ok: false, error: '이미 소유권 인증이 완료된 블로그입니다.' };
  }

  // 1블로그-1소유자: 다른 인플루언서가 이미 이 blogId를 인증했는지 확인.
  if (await isBlogOwnedByAnother(blogId, profile.id)) {
    return { ok: false, error: '이미 다른 계정이 소유권을 인증한 블로그입니다.' };
  }

  const code = generateCode();
  const codeIssuedAt = new Date();
  await prisma.blogOwnership.upsert({
    where: { influencerId: profile.id },
    create: { influencerId: profile.id, blogId, blogUrl: influencer.blogUrl, code, codeIssuedAt },
    // 블로그를 바꿨거나 재발급하는 경우 코드·blogId·발급시각 갱신, 인증 상태 초기화.
    update: { blogId, blogUrl: influencer.blogUrl, code, codeIssuedAt, verifiedAt: null },
  });

  revalidatePath('/me/profile');
  return { ok: true, code };
}

// 진행 중인 인증을 사용자가 스스로 그만둔다. 코드를 폐기해 화면이 즉시 발급 전
// 상태로 돌아간다 — 없으면 마음을 바꿔도 만료(10분)를 기다리는 수밖에 없다.
// 이미 인증이 끝난 건은 건드리지 않는다(취소가 아니라 인증 해제가 되어 버린다).
export async function cancelBlogOwnershipCodeAction(): Promise<VerifyBlogOwnershipResult> {
  const profile = await requireProfile();
  if (profile.role !== 'influencer') {
    return { ok: false, error: '인플루언서 계정만 사용할 수 있습니다.' };
  }

  await prisma.blogOwnership.deleteMany({
    where: { influencerId: profile.id, verifiedAt: null },
  });

  revalidatePath('/me/profile');
  return { ok: true };
}

// 인증 확인. 발급된 코드가 블로그 공개 텍스트(소개란/글)에 있으면 소유권을
// 확정한다. 발급 이후 다른 계정이 먼저 인증했을 수 있으니 한 번 더 점유 검사.
export async function verifyBlogOwnershipAction(): Promise<VerifyBlogOwnershipResult> {
  const profile = await requireProfile();
  if (profile.role !== 'influencer') {
    return { ok: false, error: '인플루언서 계정만 사용할 수 있습니다.' };
  }

  const record = await prisma.blogOwnership.findUnique({ where: { influencerId: profile.id } });
  if (!record) {
    return { ok: false, error: '먼저 인증 코드를 발급받아주세요.' };
  }
  // 인증 완료(코드 폐기됨) → 재사용 불가.
  if (record.verifiedAt || !record.code) {
    return { ok: false, error: '사용 불가 코드입니다.' };
  }
  // 발급 후 유효시간(10분) 초과 → 만료.
  if (isBlogCodeExpired(record.codeIssuedAt, new Date())) {
    return { ok: false, error: '만료된 코드입니다.' };
  }

  if (await isBlogOwnedByAnother(record.blogId, profile.id)) {
    return { ok: false, error: '이미 다른 계정이 소유권을 인증한 블로그입니다.' };
  }

  const text = await fetchNaverBlogPublicText(record.blogId);
  if (text == null) {
    return {
      ok: false,
      error: '블로그를 불러오지 못했습니다. 공개 상태인지 확인 후 다시 시도해주세요.',
    };
  }
  if (!blogTextContainsCode(text, record.code)) {
    return {
      ok: false,
      error:
        '블로그에서 인증 코드를 찾지 못했습니다. 소개란 또는 공개 글에 코드를 넣었는지 확인해주세요.',
    };
  }

  // 인증 완료 — verifiedAt 기록 + 코드 폐기(null)로 재사용 차단.
  await prisma.blogOwnership.update({
    where: { influencerId: profile.id },
    data: { verifiedAt: new Date(), code: null, codeIssuedAt: null },
  });

  revalidatePath('/me/profile');
  return { ok: true };
}
