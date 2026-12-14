import { createHash, timingSafeEqual } from 'node:crypto';

// 크론 route 공용 인증. 호출자는 `Authorization: Bearer <CRON_SECRET>`을 보낸다.
//
// `!==` 문자열 비교는 첫 불일치 바이트에서 멈춰 응답 시간으로 비밀값을 한 글자씩
// 맞혀 볼 여지가 있다. 양쪽을 SHA-256으로 같은 길이로 만든 뒤 timingSafeEqual로
// 비교한다(길이가 다르면 timingSafeEqual이 던지고, 길이 자체도 새지 않게 한다).
// CRON_SECRET이 비어 있으면 항상 거부한다(fail-closed).
export function isCronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = req.headers.get('authorization') ?? '';
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(`Bearer ${secret}`));
}
