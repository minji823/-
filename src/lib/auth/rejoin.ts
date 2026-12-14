import { isValidKoreanMobile, normalizePhone } from '@/lib/phone';
import { prisma } from '@/lib/prisma';

// 탈퇴 후 재가입 방지 정책. 탈퇴 시 원본 번호를 profiles.deletedPhone에
// 아카이브하므로 그 컬럼으로 조회한다.
const REJOIN_BLOCK_MS = 24 * 60 * 60 * 1000;

// 개발자·QA 테스트 계정은 24시간 제한을 무시한다. 정규화한 번호를 CSV로
// REJOIN_LIMIT_EXEMPT_PHONES에 넣는다 (.env.example 참고).
export function rejoinExemptPhones(): Set<string> {
  const raw = process.env.REJOIN_LIMIT_EXEMPT_PHONES ?? '';
  return new Set(
    raw
      .split(',')
      .map((p) => normalizePhone(p))
      .filter((p) => isValidKoreanMobile(p)),
  );
}

// 최근 24시간 내 탈퇴한 계정의 번호이면 true. 예외 목록 번호는 항상 false.
export async function isRejoinBlocked(rawPhone: string): Promise<boolean> {
  const phone = normalizePhone(rawPhone);
  if (!isValidKoreanMobile(phone)) return false;
  if (rejoinExemptPhones().has(phone)) return false;
  const cutoff = new Date(Date.now() - REJOIN_BLOCK_MS);
  const recentlyWithdrawn = await prisma.profile.findFirst({
    where: { deletedPhone: phone, deletedAt: { gte: cutoff } },
    select: { id: true },
  });
  return !!recentlyWithdrawn;
}
