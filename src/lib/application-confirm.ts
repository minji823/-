import type { Prisma } from '@prisma/client';

import {
  contentDueAtFor,
  statusAfterConfirmation,
  type ApplicationStatus,
  type CampaignType,
  type ExtraApplicationAnswer,
} from '@/lib/domain';

// 참여 확정이 남기는 변화 한 덩어리.
//
// 인플루언서 자가 확정(confirmParticipationAction)과 관리자 대행 확정
// (transitionApplicationAction) **양쪽이 이 함수만 부른다** — 두 곳에 흩어지면
// 기자단의 리턴 마감일 설정이 한쪽에서만 빠지고, 그 사고는 마감 알림톡이 안 나갈
// 때까지 드러나지 않는다.
//
// `'use server'` 파일은 async 액션만 export할 수 있어 여기(평범한 서버 모듈)에 둔다.
//
// **기자단은 confirmed 상태를 저장하지 않는다.** 확정 즉시 리턴 대기이므로 그 상태는
// 관측할 수 없고, 한 번의 UPDATE로 awaiting_return을 쓴다. 확정했다는 사실은
// confirmedAt 컬럼이 보존하므로 isConfirmedOrLater·「관리자 확정」 뱃지가
// 그대로 성립한다. 두 단계로 밟으면 중간 상태 경합과 매너온도 이중 적용이 생긴다.
export function confirmationUpdate(args: {
  campaignType: CampaignType;
  visitDate: Date;
  // 관리자가 대신 확정한 건인지. 인플루언서 자가 확정이면 플래그를 건드리지 않는다.
  byAdmin: boolean;
  // 캠페인이 정의한 확정 정보 답변. **옵셔널이 아니라 필수다** — 옵셔널이면 새로
  // 생기는 확정 경로가 조용히 빼먹을 수 있고, 그 사고는 누가 빈 확정 정보를 발견할
  // 때까지 드러나지 않는다(기자단 contentDueAt을 여기 모아 둔 것과 같은 이유).
  // 관리자 대행 확정은 물어볼 상대가 없으므로 빈 배열을 넘긴다 — 필수 인자로 두면
  // 컴파일러가 새 경로마다 이 결정을 다시 묻는다.
  confirmationAnswers: readonly ExtraApplicationAnswer[];
  // 확정정보 검토 단계를 거치는지. 판단은 confirmationNeedsReview가 한다 —
  // 여기서 다시 계산하지 않는 이유는 위 confirmationAnswers와 같다.
  needsReview: boolean;
  // 스칼라 필드만 돌려준다 — 조건부 쓰기(updateMany, lib/application-transition.ts)에도
  // 그대로 실려야 한다.
}): { status: ApplicationStatus } & Prisma.ApplicationUpdateManyMutationInput {
  const status = statusAfterConfirmation(args.campaignType, args.needsReview);
  return {
    status,
    confirmedAt: new Date(),
    confirmationAnswers: args.confirmationAnswers as unknown as Prisma.InputJsonValue,
    // 답변 버전 — 확정정보 검토가 "본 것에만 판정"을 확인하는 기준(schema 주석).
    confirmationAnswersAt: new Date(),
    // 검토를 거치는 건만 하위 상태를 갖는다 — null은 "검토 대상이 아님"이다.
    // 이전 회차의 재제출 사유가 남아 있을 수 있어 함께 지운다.
    ...(args.needsReview
      ? {
          confirmationReviewStatus: 'submitted' as const,
          confirmationReviewNote: null,
          confirmationReviewedAt: null,
        }
      : {}),
    ...(args.byAdmin ? { confirmedByAdmin: true } : {}),
    // 리턴 대기로 곧장 들어가는 흐름(기자단)만 이 시점에 마감이 정해진다. 체험단은
    // 체험이 끝나고 리턴 대기로 넘어갈 때 잡힌다. 확정정보 검토를 거치는 기자단은
    // 여기서 안 잡히고 **승인 시점**에 잡힌다 — 규칙은 하나다:
    // "awaiting_return에 착지할 때 정한다"(reviewConfirmationAnswersAction).
    ...(status === 'awaiting_return'
      ? {
          contentDueAt: contentDueAtFor({
            campaignType: args.campaignType,
            visitDate: args.visitDate,
          }),
        }
      : {}),
  };
}
