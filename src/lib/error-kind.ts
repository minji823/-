import { Prisma } from '@prisma/client';

// 로그에 남길 에러의 **종류**만 뽑는다. Prisma 에러를 통째로 찍으면 안 되는 자리가 있다 —
// PrismaClientValidationError는 문제된 인자 값을 그대로 직렬화하므로, 쓰기 인자에 자유
// 입력(지원 답변·회원 메모 등 연락처가 적히는 자리)이 들어 있으면 그 값이 로그에 평문으로
// 남는다(CLAUDE.md §개인정보 — 전화번호·이메일·주소 로그 평문 금지).
export function errorKind(e: unknown): string {
  if (e instanceof Prisma.PrismaClientKnownRequestError) return e.code;
  if (e instanceof Error) return e.name;
  return 'unknown';
}
