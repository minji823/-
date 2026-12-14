import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';

import { isValidKoreanMobile, normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';

// **이 파일은 의도적으로 'use server'가 아니다.**
//
// 아래 둘은 서버 내부 헬퍼다 — OTP 발급/검증 액션들이 본인인증 여부를 확인하고
// 가입·복구 완료 후 이력을 정리하는 데 쓴다. 'use server' 모듈에 두면 클라이언트
// 컴포넌트가 import하는 순간 액션 ID가 붙어 **가드 없는 공개 엔드포인트**가 된다.
// clearPhoneVerifications가 그렇게 노출되면 phone_verifications 행을 지워
// OTP 쓰로틀(일 5회·재발송 60초 쿨다운)을 통째로 무력화할 수 있다 — 임의 번호로
// 알림톡을 무한 발송시키는 통로다.
//
// 지금 당장 그런 노출이 있는 것은 아니었다(Next는 클라이언트가 실제로 import한
// export에만 액션 ID를 만들고, 이 둘은 서버끼리만 쓰였다). 다만 그 안전은 "아무도
// 클라이언트에서 import하지 않는다"는 우연에 기대고 있었다. 파일을 옮겨 그
// 가능성 자체를 없앤다.
//
// 공개 진입점은 phone-verification 액션들이며, 각각 필요한 가드를 직접 건다.

// 발급된 OTP의 유효 시간. 인증 완료 판정도 같은 창을 쓴다 — 인증하고 5분 넘게
// 지난 뒤의 제출은 본인인증으로 치지 않는다.
export const OTP_TTL_MS = 5 * 60 * 1000;

// 인증 성공을 "그 인증을 해낸 브라우저"에 묶는 1회용 토큰의 쿠키.
//
// 예전 판정은 "이 번호로 최근 5분 안에 인증된 행이 있는가"뿐이었다. 누가 인증했는지를
// 보지 않아서, 피해자가 아이디 찾기·탈퇴 확인 등으로 자기 번호를 인증한 직후 5분 동안
// 번호와 이메일을 아는 제3자가 비밀번호 재설정·계정 연결 액션을 불러 계정을 가로챌 수
// 있었다. 이제 인증 성공 시 무작위 토큰을 httpOnly 쿠키로 그 브라우저에만 주고 행에는
// 해시만 남긴다. 판정은 번호와 쿠키 토큰이 같은 행을 가리킬 때만 통과한다.
const VERIFY_COOKIE = 'pv_token';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// verifyPhoneOTPAction이 코드 일치를 확인한 직후 부른다. 쿠키를 심고, 행에 저장할
// 해시를 돌려준다. 쿠키 수명은 인증 판정 창(OTP_TTL_MS)과 같다.
export async function issuePhoneVerifyToken(): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  (await cookies()).set(VERIFY_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: OTP_TTL_MS / 1000,
  });
  return hashToken(token);
}

// 가입·번호변경·복구·탈퇴 폼 제출 시 호출. 이 브라우저가 TTL 안에 이 번호를
// 인증했는지 확인한다.
export async function isPhoneVerified(rawPhone: string): Promise<boolean> {
  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) return false;

  const token = (await cookies()).get(VERIFY_COOKIE)?.value;
  if (!token) return false;

  const ttlAgo = new Date(Date.now() - OTP_TTL_MS);
  const record = await prisma.phoneVerification.findFirst({
    where: { phone, verifiedAt: { not: null, gte: ttlAgo }, verifyTokenHash: hashToken(token) },
    select: { id: true },
  });
  return !!record;
}

// 가입·복구 완료 후 같은 번호의 OTP 이력 정리. 같은 번호로 추후 재시도할 때
// 잔여 row가 throttle에 걸리지 않게 비운다. 인증 쿠키도 함께 지워 한 번의 인증이
// 다음 동작에 재사용되지 않게 한다.
export async function clearPhoneVerifications(rawPhone: string): Promise<void> {
  (await cookies()).delete(VERIFY_COOKIE);
  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) return;
  await prisma.phoneVerification.deleteMany({ where: { phone } });
}
