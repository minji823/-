'use server';

import { revalidatePath } from 'next/cache';

import {
  sendCampaignSelectedAlimtalk,
  sendConfirmationApprovedAlimtalk,
  sendConfirmationResubmitAlimtalk,
  sendPaidArticleSelectedAlimtalk,
} from '@/lib/aligo';
import { confirmationUpdate } from '@/lib/application-confirm';
import { notify } from '@/lib/application-notify';
import {
  claimApplicationStatus,
  runTransition,
  STALE_APPLICATION_MESSAGE,
} from '@/lib/application-transition';
import {
  recordApplicationChange,
  voidPendingScheduleChanges,
} from '@/lib/audit/application-change';
import { canManageCampaign, requireAdmin, requireAdminOrBrand } from '@/lib/auth';
import {
  campaignPaysFee,
  canAdminAdjustSchedule,
  canTransition,
  contentDueAtFor,
  formatPaidArticleFee,
  isConfirmedOrLater,
  isPaidArticle,
  mannerScoreDeltaForTransition,
  REASON_MAX_LENGTH,
  statusAfterConfirmation,
  tooLongMessage,
  type ApplicationStatus,
} from '@/lib/domain';
import { applyMannerDelta } from '@/lib/manner-score';
import { formatKoreanMobile } from '@/lib/phone';
import { prisma } from '@/lib/prisma';
import { onReservationCancelled } from '@/lib/reservation-request';

import { revalidateAdminArea } from './revalidate';

export type TransitionResult = { ok: true } | { ok: false; error: string };
// stale — 검토 창이 본 답변이 더는 현재가 아니다. 창을 닫아 다시 열게 한다.
export type ReviewConfirmationResult = { ok: true } | { ok: false; error: string; stale?: boolean };

const STALE_CONFIRMATION_MESSAGE =
  '그 사이 확정 정보가 수정되었거나 이미 검토된 건입니다. 다시 열어 확인해주세요.';

export async function transitionApplicationAction(args: {
  applicationId: string;
  to: ApplicationStatus;
}): Promise<TransitionResult> {
  const profile = await requireAdminOrBrand();

  const app = await prisma.application.findUnique({
    where: { id: args.applicationId },
    include: {
      // paidArticleFee: 원고료 지급 체험단·PRO의 completed → paid(지급 완료) 판정.
      campaign: { select: { id: true, brandId: true, campaignType: true, paidArticleFee: true } },
    },
  });
  if (!app) return { ok: false, error: '신청을 찾을 수 없습니다.' };

  if (!canManageCampaign(profile, app.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }

  if (
    !canTransition(app.status, args.to, app.campaign.campaignType, campaignPaysFee(app.campaign))
  ) {
    return { ok: false, error: '허용되지 않은 상태 전이입니다.' };
  }

  // under_review → completed / awaiting_return goes through
  // reviewReturnContentAction (which captures the reviewNote). Refuse it
  // here so the two actions don't double-apply the manner-score delta or
  // skip the review record update.
  if (app.status === 'under_review') {
    return { ok: false, error: '검수 결정은 후기 검수 화면을 통해 진행해주세요.' };
  }

  // 확정정보 검토의 승인·재제출 요청은 reviewConfirmationAnswersAction만 통과시킨다
  // (하위 상태·재제출 사유·이력·알림톡이 함께 움직여야 한다). 위 under_review 가드와
  // 같은 이유이고, 아래 to 가드와 짝을 이룬다.
  if (app.status === 'confirmation_review') {
    return { ok: false, error: '확정정보 승인은 확정 정보 검토 화면을 통해 진행해주세요.' };
  }

  // 확정정보 검토 진입은 인플루언서의 참여 확정(confirmParticipationAction)으로만
  // 이뤄진다 — 제출된 답변 없이 관리자가 검토 단계로 밀어 넣을 수 없다. 관리자 대행
  // 확정은 검토를 건너뛰고 곧장 확정으로 간다(아래 entersConfirmation).
  if (args.to === 'confirmation_review') {
    return { ok: false, error: '확정 정보가 제출되어야 검토를 시작할 수 있습니다.' };
  }

  // 검수 시작(→ under_review)은 인플루언서의 리턴 콘텐츠 제출
  // (submitReturnContentAction)로만 진입한다. 제출 없이 관리자가 검수를 시작할
  // 수 없도록 막는다.
  if (args.to === 'under_review') {
    return { ok: false, error: '리턴 콘텐츠가 제출되어야 검수를 시작할 수 있습니다.' };
  }

  const scoreEvent = mannerScoreDeltaForTransition(app.status, args.to);

  // 이 전이로 "참여 확정" 경계를 처음 넘는가. 상태 이름으로 분기하면 안 된다 —
  // 체험단은 selected → confirmed가 그 경계지만 기자단은 selected → awaiting_return이라
  // 'confirmed'만 보면 기자단 대행 확정에서 confirmedAt이 비어 「관리자 확정」 표시가
  // 사라진다. 기자단의 리턴 마감일도 confirmationUpdate가 함께 설정한다.
  const entersConfirmation = !isConfirmedOrLater(app.status) && isConfirmedOrLater(args.to);

  // 리턴 대기 진입 시 리턴 제출 마감을 설정한다(contentDueAtFor — 체험단은 이 전환이
  // 일어난 날, 기자단은 발행 가능일이 기준이고 양쪽 다 그 날 포함 10일). 진입 경로는
  // 셋 — 체험단의 체험 완료(여기), 기자단의 참여 확정(위 confirmationUpdate), 재제출
  // 요청(reviewReturnContentAction). 마지막은 이미 잡힌 마감을 늘려주지 않으려고
  // 일부러 손대지 않는다.
  const contentDueAt =
    args.to === 'awaiting_return'
      ? contentDueAtFor({ campaignType: app.campaign.campaignType, visitDate: app.visitDate })
      : undefined;

  const committed = await runTransition(async (tx) => {
    // 첫 문장 — 위에서 읽은 상태 그대로일 때만 쓴다(lib/application-transition.ts).
    await claimApplicationStatus(tx, args.applicationId, app.status, {
      status: args.to,
      ...(contentDueAt ? { contentDueAt } : {}),
      // 운영자(어드민/브랜드)가 대신 참여 확정한 경우 표시 + 확정 시각 기록.
      ...(entersConfirmation
        ? confirmationUpdate({
            campaignType: app.campaign.campaignType,
            visitDate: app.visitDate,
            byAdmin: true,
            // **대행 확정은 확정 정보를 비운 채 넘어간다** — 관리자가 대신 눌러 주는
            // 자리라 물어볼 상대가 없다. 필수 항목이 비게 되지만 그건 지원자 상세의
            // 「확정 정보」 박스에서 나중에 채운다(어드민 목록·상세가 미기재 건수를
            // 뱃지로 띄운다 — missingRequiredExtraAnswers).
            confirmationAnswers: [],
            // 관리자가 곧 검토자라 검토 단계를 거치지 않는다 — 자기 입력을 자기가
            // 승인하는 빈 왕복이 된다(confirmationNeedsReview와 같은 판단).
            needsReview: false,
          })
        : {}),
    });
    const applied = await applyMannerDelta(tx, app.influencerId, scoreEvent?.delta ?? 0);
    // 관리자가 직접 취소로 옮긴 건은 원장에 한 줄 남긴다. **철회의 유일한 근거다** —
    // 지원건에는 `cancelled`만 남아 어느 단계에서 취소된 것인지 파생할 수 없다.
    // 종류를 participation_cancel로 적지 않는 이유: 마이페이지 라벨이 「선정 이후
    // 직접 취소」가 되어 하지도 않은 본인 취소로 읽힌다(closedReason).
    if (args.to === 'cancelled') {
      await recordApplicationChange(
        {
          applicationId: args.applicationId,
          type: 'admin_cancel',
          status: 'approved',
          before: {
            status: app.status,
            visitDate: app.visitDate.toISOString().slice(0, 10),
            applicantTime: app.applicantTime,
          },
          // 실제 적용분을 남긴다 — clamp에 걸려 깎였으면 철회도 그만큼만 되돌린다.
          mannerDelta: applied !== 0 ? applied : undefined,
          actor: { id: profile.id, name: profile.name },
        },
        tx,
      );
    }
    // 이 전이로 일정을 더는 손댈 수 없게 되면(미선정·취소·노쇼·체험 시작) 남아
    // 있던 일정 변경 요청을 닫는다 — 승인도 거절도 할 수 없는 요청이 어드민
    // 알림과 필터에 계속 남는 것을 막는다.
    if (!canAdminAdjustSchedule(args.to, app.campaign.campaignType)) {
      await voidPendingScheduleChanges(args.applicationId, tx);
    }
  });
  if (!committed.ok) {
    await revalidateAdminArea();
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  // 선정 안내 알림톡 — 상태 전이가 커밋된 뒤 best-effort로 발송. 발송 실패가
  // 선정 자체를 되돌리지는 않는다(운영자가 별도 안내 가능). 실패는 로깅만.
  if (args.to === 'selected') {
    await sendSelectionNotice(args.applicationId);
  }
  // 관리자·입점사가 취소로 옮기면 예약 현황 시트의 줄을 지우고, 예약 요청이 이미 나간
  // 건이면 담당자에게 「예약 취소」를 보낸다. 이 액션은 입점사도 부르므로 취소 구분을
  // 역할로 나눈다.
  // best-effort — 실패해도 취소는 유효하고 원장에 실패로 남아 [다시 보내기]로 보낸다.
  if (args.to === 'cancelled') {
    await onReservationCancelled(args.applicationId, profile.role === 'brand' ? 'brand' : 'admin');
  }

  await revalidateAdminArea();
  // 인플루언서 마이페이지도 이 전이의 결과(선정/거절/노쇼)를 그대로 보여준다.
  revalidatePath('/me');
  return { ok: true };
}

// 확정정보 검토 — 인플루언서가 참여 확정과 함께 낸 확정정보를 관리자가 승인하거나
// 재제출을 요청한다. 리턴 콘텐츠 검수(reviewReturnContentAction)와 같은 모양이되
// **한 가지가 다르다**: 재제출 요청이 상태를 되돌리지 않는다.
//
//   approve → status = confirmed(체험단) / awaiting_return(기자단), review=approved
//   reject  → status는 confirmation_review에 **그대로**, review=rejected + 사유
//             (인플루언서가 「확정 정보 수정」으로 고쳐 내면 saveConfirmationAnswers가
//              submitted로 되돌린다) + 재제출 요청 알림톡
//
// 상태를 selected로 되돌리지 않는 이유 (2026-09-18 정정 — 예전 주석은 "모집 정원
// 점유가 함께 풀린다"고 적었지만 **사실이 아니다**: SPOT_FILLING_STATUSES에
// `selected`가 들어 있어 내려가도 정원은 그대로 차지한다):
//
//   1. **confirmedAt 불변식이 깨진다.** 이 코드는 isConfirmedOrLater(status) ⟺
//      confirmedAt != null 을 지킨다. 재제출 요청만 예외로 selected +
//      confirmedAt을 만들면 그 조합이 관측되기 시작하는데, 「확정 이후 취소」 알림이
//      바로 이 컬럼으로 판정한다. 반대로 confirmedAt을 비우면 참여 확정을 눌렀던
//      사실이 사라져 그 상태의 취소가 알림에 잡히지 않는다.
//   2. **인플루언서 화면이 후퇴한다.** selected가 되면 「참여 확정」 버튼이 다시 떠서
//      전용 경로인 「확정 정보 재제출」 대신 확정 플로우를 처음부터 다시 타게 된다.
//   3. 상태를 새로 만들거나 되돌리지 않고 **하위 상태·화면에서만 가르는** 방식은
//      「기한 경과」·「일정 변경 요청 중」과 같은 이 레포의 패턴이다. 목록의
//      「확정 정보 검토」 필터(하위 상태 submitted만)도 이 구조라서 가능하다.
//
// 재제출 요청에는 매너온도 감점이 없다(2026-08-28 결정) — 리턴 콘텐츠 재제출(-2)과
// 다르다. 확정정보 미비는 대체로 안내 부족이나 단순 실수다.
export async function reviewConfirmationAnswersAction(input: {
  applicationId: string;
  decision: 'approve' | 'reject';
  // 재제출 요청 시 필수 — 인플루언서에게 그대로 노출되고 알림톡 본문에도 실린다.
  reviewNote?: string;
  // 검토 창이 보여 준 답변의 버전(Application.confirmationAnswersAt, ISO 또는 null).
  // 그 사이 인플루언서나 다른 관리자가 답변을 고쳤으면 판정을 거절한다 — 보지 않은
  // 답변을 승인하는 일을 막는다(리턴 검수의 expectedSubmittedAt과 같은 장치).
  // 필수 인자다: 옵셔널이면 새 호출부가 빼먹어도 컴파일러가 묻지 않는다.
  expectedAnswersAt: string | null;
}): Promise<ReviewConfirmationResult> {
  // 관리자 전용 — 확정 정보 박스는 입점사에게 보이지 않는다(features.md). 보지 못하는
  // 답변을 판정하게 둘 수 없고, docs/domain.md §4도 검토를 관리자 일로 둔다.
  const profile = await requireAdmin();

  const app = await prisma.application.findUnique({
    where: { id: input.applicationId },
    include: {
      campaign: { select: { id: true, brandId: true, campaignType: true, paidArticleFee: true } },
    },
  });
  if (!app) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, app.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  if (app.status !== 'confirmation_review') {
    return { ok: false, error: '확정정보 검토 단계의 신청만 검토할 수 있습니다.' };
  }

  const seenAt = input.expectedAnswersAt ? new Date(input.expectedAnswersAt) : null;
  if (seenAt && Number.isNaN(seenAt.getTime())) {
    return { ok: false, error: '잘못된 요청입니다.' };
  }

  if (input.decision === 'reject') {
    const reviewNote = input.reviewNote?.trim();
    if (!reviewNote) return { ok: false, error: '재제출 사유를 입력해주세요.' };
    if (reviewNote.length > REASON_MAX_LENGTH) {
      return { ok: false, error: tooLongMessage('재제출 사유', REASON_MAX_LENGTH) };
    }

    const committed = await runTransition(async (tx) => {
      // status는 건드리지 않는다 — 하위 상태만 바뀐다. 하위 상태도 읽은 그대로여야
      // 한다 — 두 검토자가 같은 제출을 동시에 처리하면 한쪽만 반영한다.
      await claimApplicationStatus(
        tx,
        app.id,
        app.status,
        {
          confirmationReviewStatus: 'rejected',
          confirmationReviewNote: reviewNote,
          confirmationReviewedAt: new Date(),
        },
        { confirmationReviewStatus: app.confirmationReviewStatus, confirmationAnswersAt: seenAt },
      );
      await recordApplicationChange(
        {
          applicationId: app.id,
          type: 'confirmation_review',
          status: 'rejected',
          rejectReason: reviewNote,
          actor: { id: profile.id, name: profile.name },
        },
        tx,
      );
    });
    if (!committed.ok) {
      await revalidateAdminArea();
      return { ok: false, error: STALE_CONFIRMATION_MESSAGE, stale: true };
    }

    // 커밋 뒤 best-effort 발송. 실패해도 재제출 요청 자체는 유효하다.
    await notify(app.id, 'confirmation-resubmit', (t) =>
      sendConfirmationResubmitAlimtalk({
        receiverPhone: t.receiverPhone,
        influencerName: t.influencerName,
        campaignTitle: t.campaignTitle,
        reason: reviewNote,
        applicationId: app.id,
      }),
    );

    await revalidateAdminArea();
    revalidatePath('/me');
    revalidatePath(`/me/applications/${app.id}`);
    return { ok: true };
  }

  // 승인 — 검토를 건너뛴 흐름과 같은 자리에 착지시킨다.
  const next = statusAfterConfirmation(app.campaign.campaignType, false);
  if (!canTransition(app.status, next, app.campaign.campaignType, campaignPaysFee(app.campaign))) {
    return { ok: false, error: '허용되지 않은 상태 전이입니다.' };
  }

  // 리턴 마감은 언제나 awaiting_return에 착지할 때 정해진다 — 확정정보를 정의한
  // 기자단은 참여 확정이 아니라 **여기가 그 시점**이다(application-confirm.ts).
  const contentDueAt =
    next === 'awaiting_return'
      ? contentDueAtFor({ campaignType: app.campaign.campaignType, visitDate: app.visitDate })
      : null;

  const committed = await runTransition(async (tx) => {
    await claimApplicationStatus(
      tx,
      app.id,
      app.status,
      {
        status: next,
        confirmationReviewStatus: 'approved',
        // 승인했으므로 직전 회차의 재제출 사유는 더 이상 안내할 내용이 아니다.
        confirmationReviewNote: null,
        confirmationReviewedAt: new Date(),
        ...(contentDueAt ? { contentDueAt } : {}),
      },
      { confirmationReviewStatus: app.confirmationReviewStatus, confirmationAnswersAt: seenAt },
    );
    await recordApplicationChange(
      {
        applicationId: app.id,
        type: 'confirmation_review',
        status: 'approved',
        actor: { id: profile.id, name: profile.name },
      },
      tx,
    );
  });
  if (!committed.ok) {
    await revalidateAdminArea();
    return { ok: false, error: STALE_CONFIRMATION_MESSAGE, stale: true };
  }

  // 커밋 뒤 best-effort 발송. 재제출 요청만 통보되고 승인은 아무 알림이 없던 공백을
  // 해당 템플릿이 메운다 — 승인은 사용자가 보고 있지 않을 때 일어나는 상태 변화다.
  // 확정정보를 정의하지 않은 캠페인은 여기까지 오지 않는다(위 confirmation_review 게이트).
  await notify(app.id, 'confirmation-approved', (t) =>
    sendConfirmationApprovedAlimtalk({ ...t, scheduledDateTime: t.visitDateTime }),
  );

  await revalidateAdminArea();
  revalidatePath('/me');
  revalidatePath(`/me/applications/${app.id}`);
  return { ok: true };
}

async function sendSelectionNotice(applicationId: string): Promise<void> {
  try {
    const app = await prisma.application.findUnique({
      where: { id: applicationId },
      select: {
        visitDate: true,
        applicantTime: true,
        numAdults: true,
        numChildren: true,
        influencer: { select: { name: true, phone: true } },
        // Alimtalk goes to Korean influencers → use the ko columns.
        campaign: {
          select: {
            // 버튼 2([캠페인 상세 바로가기])의 링크에 들어간다.
            id: true,
            titleKo: true,
            // 기자단 건은 전용 템플릿으로 갈라진다 — 아래 참고.
            campaignType: true,
            paidArticleFee: true,
          },
        },
      },
    });
    if (!app) return;

    const phone = app.influencer.phone;
    if (!phone) {
      console.warn('[sendSelectionNotice] no phone on profile, skipping', { applicationId });
      return;
    }

    const visitDate = app.visitDate.toISOString().slice(0, 10);
    const visitDateTime = app.applicantTime ? `${visitDate} ${app.applicantTime}` : visitDate;

    // 기자단 건은 전용 템플릿으로 보낸다. 체험단본은 본문에 "이용 일시"와
    // "예약 인원 : 성인 N 명 / 소아 N 명"이 박혀 있어, 인원을 받지 않는 기자단
    // 건에는 "성인 0 명 / 소아 0 명"이 그대로 나간다 — 두 벌이 남는 유일한 사건이다
    // (나머지는 #{캠페인유형} 통합본 한 벌로 합쳤다).
    if (isPaidArticle(app.campaign.campaignType)) {
      // 금액은 기자단 캠페인 필수값(validatePaidArticleFee)이라 비어 있을 수 없다.
      // 그래도 비면 "원고료 : 원"으로 나가므로 보내지 않고 남긴다.
      if (app.campaign.paidArticleFee === null) {
        console.error('[sendSelectionNotice] paid_article campaign has no fee, skipping', {
          applicationId,
        });
        return;
      }
      const paidResult = await sendPaidArticleSelectedAlimtalk({
        receiverPhone: phone,
        influencerName: app.influencer.name,
        campaignTitle: app.campaign.titleKo,
        contactPhone: formatKoreanMobile(phone),
        // 등록본이 `#{원고료}`라 서식이 붙은 금액을 통째로 넣는다 — 구본의
        // `#{원고료금액}원`과 반대 규약이다(「350,000원원」 사고를 막으려 뒤집었다).
        feeText: formatPaidArticleFee(app.campaign.paidArticleFee),
        // 기자단 건의 visitDate는 컨텐츠 발행 가능일이다(시간은 받지 않는다).
        publishDate: visitDate,
        applicationId,
        campaignId: app.campaign.id,
      });
      if (!paidResult.ok) {
        console.error('[sendSelectionNotice] paid-article alimtalk failed', {
          applicationId,
          error: paidResult.error,
        });
      }
      return;
    }
    const result = await sendCampaignSelectedAlimtalk({
      receiverPhone: phone,
      influencerName: app.influencer.name,
      campaignTitle: app.campaign.titleKo,
      contactPhone: formatKoreanMobile(phone),
      visitDateTime,
      numAdults: app.numAdults,
      numChildren: app.numChildren,
      applicationId,
      campaignId: app.campaign.id,
    });
    if (!result.ok) {
      console.error('[sendSelectionNotice] alimtalk failed', {
        applicationId,
        error: result.error,
      });
    }
  } catch (e) {
    console.error('[sendSelectionNotice] unexpected error', { applicationId, error: e });
  }
}
