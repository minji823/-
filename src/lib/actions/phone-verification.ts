'use server';

import { createHmac, randomInt } from 'node:crypto';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';

import { sendOtpAlimtalk } from '@/lib/aligo';
import { requireProfile } from '@/lib/auth';
import { hasPasswordLogin } from '@/lib/auth/account-kind';
import { issuePhoneVerifyToken, OTP_TTL_MS } from '@/lib/auth/phone-verification';
import { isRejoinBlocked, rejoinExemptPhones } from '@/lib/auth/rejoin';
import { kstToday } from '@/lib/kst';
import { sendLarkNotice } from '@/lib/lark';
import { isValidKoreanMobile, normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';

// OTP 정책. 도용·무차별 시도 방지용 임계치.
// (OTP_TTL_MS는 인증 완료 판정과 공유하므로 auth/phone-verification이 갖는다)
const RESEND_COOLDOWN_MS = 60 * 1000; // 같은 번호 재발송 1분 쿨다운
const MAX_DAILY_REQUESTS = 5; // 24시간 내 발급 최대 5회
const MAX_VERIFY_ATTEMPTS = 5; // 한 OTP당 검증 시도 5회
const IP_WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS_PER_IP = 20; // IP당 1시간 20건 (모바일망 공유 IP 고려, 2026-11-23 결정)
const DAILY_ALERT_THRESHOLD = 300; // 하루 발송량이 이 배수에 닿을 때마다 Lark 알림(차단 없음)

// retryAfterSec: 재발송 쿨다운으로 거절된 경우 남은 초. 클라이언트가 이 값으로
// 발송 버튼을 카운트다운 타이머로 표시한다(빨간 텍스트 대신). 새로고침으로
// 클라이언트 타이머가 사라져도 서버 기준 남은 시간을 복원한다.
// phoneInUse: 이미 가입된 번호일 때 소유 계정의 통합 가능 여부.
//   'integratable' = 카카오 전용(비밀번호 미설정) → 이메일 로그인 추가(통합) 유도
//   'registered'   = 이미 이메일/비번 로그인 가능 → 로그인/비번찾기 안내
export type RequestResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      retryAfterSec?: number;
      phoneInUse?: 'integratable' | 'registered';
    };
export type VerifyResult = { ok: true } | { ok: false; error: string };

// 동일 번호로 이미 가입된 (탈퇴하지 않은) 사용자가 있으면 true. 카카오 OAuth
// 가입자는 raw_user_meta_data.phone이 없을 수 있어 phone 컬럼이 NULL인 row는
// 자연스럽게 통과. 탈퇴 계정은 phone을 tombstone(null)하므로 자동 제외.
async function isPhoneAlreadyRegistered(normalizedPhone: string): Promise<boolean> {
  const existing = await prisma.profile.findFirst({
    where: { phone: normalizedPhone },
    select: { id: true },
  });
  return !!existing;
}

// 이미 가입된 번호의 소유 계정이 통합 대상(카카오 전용=비밀번호 없음)인지,
// 이미 이메일/비번 로그인이 가능한지 판정.
async function classifyPhoneOwner(ownerId: string): Promise<'integratable' | 'registered'> {
  return (await hasPasswordLogin(ownerId)) ? 'registered' : 'integratable';
}

function generateOtp(): string {
  // 6자리 숫자. 추측 가능한 Math.random() 대신 CSPRNG를 쓴다.
  return randomInt(100000, 1000000).toString();
}

// 발송을 요청한 IP의 HMAC. Caddy가 X-Real-IP를 접속 주소로 **덮어써** 넘기므로
// (Caddyfile header_up) 클라이언트가 위조할 수 없다. 원문 IP는 저장하지 않는다 —
// IPv4는 경우의 수가 적어 평문 해시는 역산되므로 서버 비밀값을 키로 쓴다.
// 헤더가 없으면(Caddy 앞단이 없는 로컬 개발) null을 돌려주고 IP 한도를 건너뛴다.
async function requesterIpHash(): Promise<string | null> {
  const ip = (await headers()).get('x-real-ip')?.trim();
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!ip || !key) return null;
  return createHmac('sha256', key).update(`otp-ip:${ip}`).digest('hex');
}

// 발급 기록 선점을 직렬화하는 advisory lock 키(임의의 고정 상수). 한도 확인과
// 기록 INSERT 사이에 다른 요청이 끼면 둘 다 "아직 0건"을 보고 발송한다 — 동시 요청
// N개로 번호당 일 5회를 뚫던 경로다. 트랜잭션이 짧아(조회 몇 번 + INSERT) 전역 잠금
// 하나로 충분하고, 그래야 일일 발송량 집계도 정확하다.
const OTP_ISSUE_LOCK_KEY = 728_301_001;

// 공용 발송 파이프라인 — 한도 확인과 기록 선점을 잠금 안에서 한 뒤, 잠금 밖에서
// 발송한다. 발송 전 precondition(중복 여부·계정 존재 여부)은 각 진입점에서 검사한다.
//
// deliver: false — 기록 선점(재발송 쿨다운·일일 한도·IP 한도 포함)까지 똑같이 하고
// 알림톡만 보내지 않는다. 응답만으로 가입 여부를 가릴 수 없게 하려는 진입점(아이디 찾기·
// 계정 통합)이 미가입 번호에 쓴다. 한도를 건너뛰면 "두 번째 요청이 쿨다운에 걸리는지"로
// 다시 가려진다. 남은 코드는 아무도 받지 못해 검증될 일이 없다.
async function issueOtp(
  phone: string,
  t: Awaited<ReturnType<typeof getTranslations>>,
  { deliver = true }: { deliver?: boolean } = {},
): Promise<RequestResult> {
  const code = generateOtp();
  const ipHash = await requesterIpHash();

  type Claim = { ok: true; id: string; sentToday: number } | { ok: false; result: RequestResult };
  const claim = await prisma.$transaction(async (tx): Promise<Claim> => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${OTP_ISSUE_LOCK_KEY})`;

    const now = new Date();
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const recent = await tx.phoneVerification.findMany({
      where: { phone, createdAt: { gte: dayAgo } },
      orderBy: { createdAt: 'desc' },
      take: MAX_DAILY_REQUESTS,
      select: { createdAt: true },
    });

    // 개발·QA 예외 번호는 일일 발급 한도(5회/일)를 우회한다. 재발송 쿨다운(60초)은
    // 그대로 적용(무차별 발송 방지).
    const exempt = rejoinExemptPhones().has(phone);
    if (!exempt && recent.length >= MAX_DAILY_REQUESTS) {
      return { ok: false, result: { ok: false, error: t('phone.errorDailyLimit') } };
    }
    const last = recent[0];
    if (last && now.getTime() - last.createdAt.getTime() < RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil(
        (RESEND_COOLDOWN_MS - (now.getTime() - last.createdAt.getTime())) / 1000,
      );
      // retryAfterSec를 실어 클라이언트가 발송 버튼을 타이머로 전환하게 한다.
      return {
        ok: false,
        result: {
          ok: false,
          error: t('phone.errorCooldown', { seconds: waitSec }),
          retryAfterSec: waitSec,
        },
      };
    }

    // 번호를 바꿔 가며 보내는 남용(SMS 비용·알리고 잔액 소진)은 번호당 한도로 못 막는다.
    // 모바일망은 공인 IP를 여럿이 나눠 써서 한도를 넉넉히 둔다.
    if (ipHash && !exempt) {
      const fromIp = await tx.phoneVerification.count({
        where: {
          requesterIpHash: ipHash,
          createdAt: { gte: new Date(now.getTime() - IP_WINDOW_MS) },
        },
      });
      if (fromIp >= MAX_REQUESTS_PER_IP) {
        return { ok: false, result: { ok: false, error: t('phone.errorTooManyRequests') } };
      }
    }

    const row = await tx.phoneVerification.create({
      data: {
        phone,
        code,
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        requesterIpHash: ipHash,
      },
      select: { id: true },
    });
    const sentToday = await tx.phoneVerification.count({
      where: { createdAt: { gte: new Date(`${kstToday(now)}T00:00:00+09:00`) } },
    });
    return { ok: true, id: row.id, sentToday };
  });
  if (!claim.ok) return claim.result;
  if (!deliver) return { ok: true };

  const send = await sendOtpAlimtalk(phone, code);
  if (!send.ok) {
    // 발송 실패 건은 한도에 셈하지 않는다 — 선점한 기록을 되돌린다.
    await prisma.phoneVerification.delete({ where: { id: claim.id } }).catch(() => undefined);
    return { ok: false, error: send.error };
  }

  // 차단하지 않고 알리기만 한다 — 정상 가입이 몰린 날을 막지 않기 위해서다.
  // 잠금 안에서 센 값이라 문턱(300, 600, …)마다 정확히 한 번 울린다.
  if (claim.sentToday % DAILY_ALERT_THRESHOLD === 0) {
    await sendLarkNotice({
      title: '인증번호 발송량 경고',
      body: `오늘(KST) 인증번호 발송이 **${claim.sentToday}건**에 도달했습니다. 평소보다 많다면 대량 발송 남용 여부를 확인해주세요. 알리고 잔액은 다른 서비스와 공유됩니다.`,
      template: 'orange',
    }).catch(() => undefined);
  }

  return { ok: true };
}

// 가입 폼용 — 번호가 아직 미가입이어야 한다(중복 차단 + 24h 재가입 방지).
export async function requestPhoneVerificationAction(rawPhone: string): Promise<RequestResult> {
  const t = await getTranslations();
  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: t('phone.errorInvalidMobile') };
  }

  // 중복 가입 차단 — OTP 발송 전에 먼저 체크해서 사용자가 코드 받고도
  // 가입 거절당하는 UX를 막는다. 소유 계정이 카카오 전용이면 통합(이메일 로그인
  // 추가) 유도를 위해 phoneInUse 종류를 실어 보낸다.
  const owner = await prisma.profile.findFirst({
    where: { phone },
    select: { id: true },
  });
  if (owner) {
    return {
      ok: false,
      error: t('phone.errorPhoneInUse'),
      phoneInUse: await classifyPhoneOwner(owner.id),
    };
  }
  // 최근 탈퇴 번호는 24시간 재가입 제한.
  if (await isRejoinBlocked(phone)) {
    return { ok: false, error: t('phone.errorRejoinBlocked') };
  }

  return issueOtp(phone, t);
}

// 비밀번호 재설정용 — 입력한 이메일(아이디) + 전화번호가 같은 (탈퇴하지 않은)
// 계정과 일치할 때만 OTP를 발송한다. 정확한 계정으로 본인인증을 유도.
export async function requestPhoneOtpForResetAction(
  rawPhone: string,
  rawEmail: string,
): Promise<RequestResult> {
  const t = await getTranslations();
  const phone = normalizePhone(rawPhone);
  const email = rawEmail.trim();
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: t('phone.errorInvalidMobile') };
  }
  if (!email) {
    return { ok: false, error: t('recover.emailRequired') };
  }

  const profile = await prisma.profile.findFirst({
    where: { phone, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!profile || profile.email.toLowerCase() !== email.toLowerCase()) {
    return { ok: false, error: t('recover.emailPhoneMismatch') };
  }
  // 카카오 전용 계정은 재설정할 비밀번호가 없다 — 인증번호를 보내기 전에 계정 통합으로
  // 안내한다(resetPasswordByPhoneAction도 같은 기준으로 막는다). 이메일·번호 짝을 이미
  // 맞힌 뒤라 새로 새는 정보는 계정 종류뿐이다.
  if (!(await hasPasswordLogin(profile.id))) {
    return { ok: false, error: t('recover.kakaoOnlyNoPassword') };
  }

  return issueOtp(phone, t);
}

// 계정 복구·통합용 — 번호가 기존 (탈퇴하지 않은) 계정에 있을 때만 실제로 발송한다.
// 아이디 찾기 / 소셜·일반 통합에서 본인인증에 사용.
export async function requestPhoneOtpForAccountAction(rawPhone: string): Promise<RequestResult> {
  const t = await getTranslations();
  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: t('phone.errorInvalidMobile') };
  }

  // 가입 여부를 응답으로 알려주지 않는다(2026-12-02). 예전엔 미가입 번호에 「가입된 계정을
  // 찾을 수 없습니다」를 돌려줘, 로그인 없이 번호 목록을 넣어 회원 명단을 만들 수 있었다.
  // 미가입 번호도 같은 「발송됨」 응답을 주고 알림톡만 보내지 않는다(issueOtp deliver).
  // 화면은 「가입된 번호로만 발송된다」고 미리 안내한다(phone.accountModeHelp).
  // 남는 차이는 알림톡 API 왕복 시간뿐이다.
  const registered = await isPhoneAlreadyRegistered(phone);
  return issueOtp(phone, t, { deliver: registered });
}

// 마이페이지 전화번호 변경용 — 새 번호는 아직 아무 계정도 쓰고 있지 않아야 하고,
// 현재 내 번호와 달라야 한다.
//
// 가입용(requestPhoneVerificationAction)을 재사용하지 않는 이유 둘:
//   1) phoneInUse 분류는 통합 가입 유도 전용 UX인데, 로그인한 제3자가 임의 번호를
//      넣어 그 번호 주인의 계정 종류를 캐내는 통로가 된다. 여기선 평평한
//      "이미 사용 중" 하나면 충분하다.
//   2) "현재 내 번호와 같음" 검사가 없어 자기 번호를 넣으면 "다른 번호로 가입
//      해주세요"라는 엉뚱한 문구가 뜬다.
export async function requestPhoneOtpForChangeAction(rawPhone: string): Promise<RequestResult> {
  const profile = await requireProfile();
  const t = await getTranslations();
  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: t('phone.errorInvalidMobile') };
  }

  // 발송 전에 잡아야 알림톡 1건과 일일 5회 쿼터를 낭비하지 않는다.
  if (profile.phone && normalizePhone(profile.phone) === phone) {
    return { ok: false, error: t('phone.errorSameAsCurrent') };
  }
  // 탈퇴 행은 phone을 NULL로 tombstone하므로 자연히 제외된다.
  if (await isPhoneAlreadyRegistered(phone)) {
    return { ok: false, error: t('phone.errorPhoneTaken') };
  }

  // isRejoinBlocked는 적용하지 않는다 — 24시간 제한은 탈퇴 후 즉시 재가입으로
  // 이력을 세탁하는 것을 막는 정책이고, 번호 변경은 계정을 새로 만들지도 아무것도
  // 리셋하지도 않는다. 적용하면 "24시간 후 다시 가입할 수 있습니다"라는 문맥에
  // 맞지 않는 문구까지 나온다. 빠뜨린 게 아니라 뺀 것이다.
  return issueOtp(phone, t);
}

// 회원 탈퇴 본인확인용 — 위와 조건이 정반대다. 등록된 **본인** 번호여야 한다.
// requestPhoneOtpForAccountAction은 "어떤 계정이든 가입된 번호"면 통과시키므로
// 쓸 수 없다 — 남의 번호를 넣어 그 사람 휴대폰으로 알림톡을 쏘는 통로가 된다.
export async function requestPhoneOtpForWithdrawAction(rawPhone: string): Promise<RequestResult> {
  const profile = await requireProfile();
  const t = await getTranslations();
  const phone = normalizePhone(rawPhone);
  if (!profile.phone || normalizePhone(profile.phone) !== phone) {
    return { ok: false, error: t('phone.errorNotOwnNumber') };
  }
  return issueOtp(phone, t);
}

export async function verifyPhoneOTPAction(
  rawPhone: string,
  inputCode: string,
): Promise<VerifyResult> {
  const t = await getTranslations();
  const phone = normalizePhone(rawPhone);
  const code = inputCode.trim();
  if (!isValidKoreanMobile(phone)) {
    return { ok: false, error: t('phone.errorInvalidMobileFormat') };
  }
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: t('phone.errorOtpFormat') };
  }

  const record = await prisma.phoneVerification.findFirst({
    where: { phone, verifiedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!record) {
    return { ok: false, error: t('phone.errorNoRequest') };
  }
  if (record.expiresAt < new Date()) {
    return { ok: false, error: t('phone.errorExpired') };
  }
  // 시도 횟수를 비교 **전에** 조건부로 차감한다. 읽고 비교한 뒤 올리면 동시에 보낸
  // 추측 N개가 모두 "아직 0회"를 보고 비교까지 가서 5회 제한이 무의미해진다.
  const charged = await prisma.phoneVerification.updateMany({
    where: { id: record.id, verifiedAt: null, attempts: { lt: MAX_VERIFY_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (charged.count === 0) {
    return { ok: false, error: t('phone.errorMaxAttempts') };
  }

  if (record.code !== code) {
    const used = await prisma.phoneVerification.findUnique({
      where: { id: record.id },
      select: { attempts: true },
    });
    const left = MAX_VERIFY_ATTEMPTS - (used?.attempts ?? MAX_VERIFY_ATTEMPTS);
    return {
      ok: false,
      error: left > 0 ? t('phone.errorMismatch', { left }) : t('phone.errorMaxAttempts'),
    };
  }

  // 인증을 이 브라우저에 묶는다 — 판정(isPhoneVerified)은 쿠키 토큰이 맞아야 통과한다.
  const verifyTokenHash = await issuePhoneVerifyToken();
  await prisma.phoneVerification.update({
    where: { id: record.id },
    data: { verifiedAt: new Date(), verifyTokenHash },
  });
  return { ok: true };
}
