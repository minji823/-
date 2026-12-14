'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { requireProfile } from '@/lib/auth';
import { clearPhoneVerifications, isPhoneVerified } from '@/lib/auth/phone-verification';
import type { SocialPlatform } from '@/lib/domain/social';
import { asVerifiedSocialMap, type VerifiedSocialMap } from '@/lib/domain/verified-social';
import { isValidEmail } from '@/lib/email';
import { isValidKoreanMobile, normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';
import { collectSocialForSubmit, collectVerifiedSocialsForRefresh } from '@/lib/social/collect';
import { normalizeSocialUrl, socialUrlFormatError } from '@/lib/social/url';

export interface UpdateMyProfileInput {
  name: string;
  // 로그인 아이디(profile.email)가 아니라 운영팀이 연락할 주소. 빈 문자열은 해제.
  contactEmail?: string;
  blogUrl?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
}

export type UpdateMyProfileResult = { ok: true } | { ok: false; error: string };

// 마이페이지 "내 정보" 탭 저장. 인플루언서 본인이 이름 + 소셜 URL을 수정한다.
// 이메일(인증 식별자)·전화번호(본인 인증 필요)·매너 온도는 여기서 다루지 않는다.
// 소셜 URL은 Influencer 행에 저장 — 신청 폼 prefill과 동일 소스라 다음 신청부터
// 자동완성에도 반영된다. 저장 시 각 URL을 검증·수집해 verifiedSocials 스냅샷도
// 함께 갱신한다. 블로그·유튜브는 실재 검증(없으면 차단)하고, 인스타그램은 URL
// 형식만 검사한다(형식이 틀리면 차단).
export async function updateMyProfileAction(
  input: UpdateMyProfileInput,
): Promise<UpdateMyProfileResult> {
  const profile = await requireProfile();
  if (profile.role !== 'influencer') {
    return { ok: false, error: '인플루언서 계정만 수정할 수 있습니다.' };
  }

  const name = input.name.trim();
  if (!name) return { ok: false, error: '이름을 입력해주세요.' };

  // 연락 이메일은 인증하지 않는다 — 이 서비스는 사용자에게 메일을 보내지 않으므로
  // 확인 링크를 띄울 채널 자체가 없다. 형식만 본다. 빈 값은 해제(NULL)다.
  const contactEmail = input.contactEmail?.trim() ?? '';
  if (contactEmail && !isValidEmail(contactEmail)) {
    return { ok: false, error: '이메일 형식이 올바르지 않습니다.' };
  }
  const nextContactEmail = contactEmail || null;
  const contactEmailChanged = nextContactEmail !== profile.contactEmail;

  const blogUrl = normalizeSocialUrl(input.blogUrl ?? '');
  const instagramUrl = normalizeSocialUrl(input.instagramUrl ?? '');
  const youtubeUrl = normalizeSocialUrl(input.youtubeUrl ?? '');
  const socialUrls: [SocialPlatform, string][] = [
    ['blog', blogUrl],
    ['instagram', instagramUrl],
    ['youtube', youtubeUrl],
  ];
  // 어떤 채널을 필수로 받을지는 캠페인이 정하므로, 프로필에서는 모두 선택 입력.
  // 입력된 값만 형식 검사 — 외부 조회 전에 전부 먼저 본다.
  for (const [platform, url] of socialUrls) {
    const formatError = url ? socialUrlFormatError(platform, url) : null;
    if (formatError) return { ok: false, error: formatError };
  }

  const existing = await prisma.influencer.findUnique({
    where: { id: profile.id },
    select: { id: true, verifiedSocials: true, blogUrl: true },
  });
  const prior = asVerifiedSocialMap(existing?.verifiedSocials);
  // 블로그 URL이 한 번이라도 바뀌면 기존 소유권 인증은 폐기한다(재인증 필요).
  const blogUrlChanged = (existing?.blogUrl ?? null) !== (blogUrl || null);

  // 각 URL을 검증·수집. 존재하지 않거나 형식이 틀리면 차단. 조회 실패는 새 URL이면
  // 차단, 저장돼 있던 URL이면 이전 스냅샷 유지(collectSocialForSubmit).
  const verifiedSocials: VerifiedSocialMap = {};
  for (const [platform, url] of socialUrls) {
    if (!url) continue;
    const result = await collectSocialForSubmit(platform, url, prior[platform]);
    if (!result.ok) return { ok: false, error: result.error };
    verifiedSocials[platform] = result.verified;
  }

  const socialData = {
    blogUrl: blogUrl || null,
    instagramUrl: instagramUrl || null,
    youtubeUrl: youtubeUrl || null,
    verifiedSocials: verifiedSocials as unknown as Prisma.InputJsonValue,
  };

  await prisma.$transaction(async (tx) => {
    await tx.profile.update({
      where: { id: profile.id },
      data: { name, contactEmail: nextContactEmail },
    });
    // 연락처는 운영팀이 실제로 닿는 경로라 바뀐 사실이 남아야 한다 — 전화번호와
    // 같은 취지(changeMyPhoneAction 주석). 값이 실제로 달라질 때만 기록한다.
    if (contactEmailChanged) {
      await tx.memberAuditLog.create({
        data: {
          profileId: profile.id,
          actorId: profile.id,
          actorName: profile.name,
          action: 'contact_email_change',
          detail: { from: profile.contactEmail, to: nextContactEmail },
        },
      });
    }
    // 신청 이력이 없어 Influencer 행이 없고 입력도 전부 비었으면 생성하지 않는다.
    if (existing || blogUrl || instagramUrl || youtubeUrl) {
      await tx.influencer.upsert({
        where: { id: profile.id },
        create: { id: profile.id, ...socialData },
        update: socialData,
      });
    }
    // 블로그 URL 변경 시 소유권 인증 폐기 — 이름 옆/우측 "인증됨"이 즉시 사라지고
    // 새 블로그로 재인증해야 한다.
    if (blogUrlChanged) {
      await tx.blogOwnership.deleteMany({ where: { influencerId: profile.id } });
    }
  });

  revalidatePath('/me/profile');
  revalidatePath('/me');
  return { ok: true };
}

// 중복 번호를 트랜잭션 밖으로 알리기 위한 표지. 사용자에게 돌려줄 문구로만 쓰고
// 번호 자체는 싣지 않는다(CLAUDE.md §개인정보 — 에러 메시지에 평문 금지).
class PhoneTakenError extends Error {}

// 마이페이지 전화번호 변경. 새 번호로 받은 OTP가 소유 증명이다.
//
// 연락처를 바꾸는 유일한 통로여야 한다 — 신청·신청수정 폼의 역동기화는 같은
// 이유로 "번호가 없을 때의 최초 채움"으로 좁혔다(applications.ts).
export async function changeMyPhoneAction(rawPhone: string): Promise<UpdateMyProfileResult> {
  const profile = await requireProfile();
  if (profile.role !== 'influencer') {
    return { ok: false, error: '인플루언서 계정만 변경할 수 있습니다.' };
  }

  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: '010으로 시작하는 휴대폰 번호를 입력해주세요.' };
  }
  const current = profile.phone ? normalizePhone(profile.phone) : null;
  if (current === phone) return { ok: false, error: '현재 등록된 번호와 같습니다.' };

  // 클라이언트의 "인증됨" state는 근거가 아니다 — 최근 5분 내 verified row를
  // 서버가 다시 확인한다(signupAction과 같은 규약).
  if (!(await isPhoneVerified(phone))) {
    return { ok: false, error: '휴대폰 인증을 먼저 완료해주세요.' };
  }

  try {
    await prisma.$transaction(async (tx) => {
      // TOCTOU — 발송 시점 검사 이후 5분 사이에 다른 사람이 선점했을 수 있다.
      // 최종 방어선은 profiles_phone_key이고 여기선 흔한 경우를 읽을 수 있는
      // 문구로 먼저 걸러낸다.
      const taken = await tx.profile.findFirst({
        where: { phone, NOT: { id: profile.id } },
        select: { id: true },
      });
      if (taken) throw new PhoneTakenError();

      await tx.profile.update({ where: { id: profile.id }, data: { phone } });
      // 어드민 액션들이 쓰는 best-effort 감사 기록과 달리 같은 트랜잭션에 넣는다 —
      // 모든 알림톡의 수신처가 바뀌는 일이라 기록 없이 성공하면 안 된다.
      await tx.memberAuditLog.create({
        data: {
          profileId: profile.id,
          actorId: profile.id,
          actorName: profile.name,
          action: 'phone_change',
          detail: { from: current, to: phone },
        },
      });
    });
  } catch (err) {
    if (err instanceof PhoneTakenError) {
      return { ok: false, error: '이미 사용 중인 전화번호입니다.' };
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return { ok: false, error: '이미 사용 중인 전화번호입니다.' };
    }
    throw err;
  }

  // 커밋 이후에 소진 — 같은 OTP로 두 번 바꾸지 못하게 한다. 트랜잭션 안에서
  // 지우면 롤백 시 인증만 날아간다.
  await clearPhoneVerifications(phone).catch(() => undefined);

  revalidatePath('/me/profile');
  revalidatePath('/me');
  return { ok: true };
}

// 마이페이지 "새로고침" — 저장된 소셜 URL들로 최신 데이터를 다시 수집해
// verifiedSocials 스냅샷만 갱신한다(URL 자체는 건드리지 않음). 존재하지 않게
// 바뀐 계정은 verified=false로 떨어뜨리되 차단하지는 않는다(이미 저장된 값이므로).
export async function refreshMySocialProfilesAction(): Promise<UpdateMyProfileResult> {
  const profile = await requireProfile();
  if (profile.role !== 'influencer') {
    return { ok: false, error: '인플루언서 계정만 사용할 수 있습니다.' };
  }

  const row = await prisma.influencer.findUnique({
    where: { id: profile.id },
    select: { blogUrl: true, instagramUrl: true, youtubeUrl: true, verifiedSocials: true },
  });
  if (!row) return { ok: false, error: '등록된 소셜 URL이 없습니다.' };

  // 이전 스냅샷을 넘겨, 이번에 조회하지 못한 항목은 예전 값을 그대로 두게 한다 —
  // 사용자가 한 일은 최신화 요청뿐인데 일시적 조회 실패로 「인증됨」이 사라지면
  // 버튼을 누른 것이 손해가 된다. 크론은 반대로 prior 없이 부른다(아래 참고).
  const verifiedSocials = await collectVerifiedSocialsForRefresh(
    row,
    asVerifiedSocialMap(row.verifiedSocials),
  );

  await prisma.influencer.update({
    where: { id: profile.id },
    data: { verifiedSocials: verifiedSocials as unknown as Prisma.InputJsonValue },
  });

  revalidatePath('/me/profile');
  revalidatePath('/me');
  return { ok: true };
}
