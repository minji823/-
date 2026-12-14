'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { confirmationUpdate } from '@/lib/application-confirm';
import {
  claimApplicationStatus,
  runTransition,
  STALE_APPLICATION_MESSAGE,
  StaleApplicationError,
} from '@/lib/application-transition';
import { recordApplicationChange, type ApplicationSnapshot } from '@/lib/audit/application-change';
import { requireOnboarded, requireProfile } from '@/lib/auth';
import {
  applicationFieldConfig,
  asVerifiedSocialMap,
  campaignPaysFee,
  canTransition,
  confirmationNeedsReview,
  extraAnswerDrafts,
  isCampaignClosed,
  isConfirmDeadlinePassed,
  isConfirmedOrLater,
  parseExtraApplicationAnswers,
  parseExtraApplicationFields,
  PHONE_REQUIRED_TO_APPLY_MESSAGE,
  reapplyMode,
  retainOwnedExtraAnswerFiles,
  SOCIAL_PLATFORM_LABEL,
  statusAfterConfirmation,
  toExtraApplicationAnswers,
  validateApplicationHeadcount,
  validateExtraApplicationAnswers,
  validateVisitSchedule,
  visitWindowFromColumns,
  type SocialPlatform,
  type VerifiedSocialMap,
} from '@/lib/domain';
import { errorKind } from '@/lib/error-kind';
import { kstToday } from '@/lib/kst';
import { prisma } from '@/lib/prisma';
import { toDateString } from '@/lib/queries/campaigns';
import {
  applicationSocialSlots,
  blockingRegisteredSlots,
  reregisterSocialMessage,
} from '@/lib/social/application-socials';
import { collectSocialForSubmit } from '@/lib/social/collect';
import { normalizeSocialUrl, socialUrlFormatError } from '@/lib/social/url';

import { revalidateAdminArea } from './revalidate';

export interface ApplyInput {
  campaignId: string;
  blogUrl?: string;
  // 캠페인이 정의한 추가 수집 필드의 답변. 클라이언트가 보낸 목록을 그대로 믿지 않고
  // 캠페인 정의를 기준으로 재검증·재조립한다(아래).
  extraAnswers?: unknown;
  instagramUrl?: string;
  youtubeUrl?: string;
  visitDate: string;
  // HH:MM, only sent when the campaign opts in via collectsApplicantTime.
  applicantTime?: string;
  numAdults: number;
  numChildren: number;
}

export type ApplyResult = { ok: true } | { ok: false; error: string };

export async function applyToCampaignAction(input: ApplyInput): Promise<ApplyResult> {
  // requireProfile이 아니라 requireOnboarded — 가입을 마치지 않은 임시 카카오
  // 계정으로 신청이 통과하면 그 계정이 데이터를 가진 채 굳어, 계정 통합을
  // 건너뛴 두 번째 계정이 된다.
  const profile = await requireOnboarded();

  if (profile.role !== 'influencer') {
    return { ok: false, error: '인플루언서 계정만 신청할 수 있습니다.' };
  }

  if (!input.visitDate) {
    return { ok: false, error: '필수 정보가 누락되었습니다.' };
  }
  // 연락처는 인증된 프로필 번호만 쓴다 — 폼에 적은 번호는 받지 않는다.
  if (!profile.phone) {
    return { ok: false, error: PHONE_REQUIRED_TO_APPLY_MESSAGE };
  }

  const campaign = await prisma.campaign.findFirst({
    where: { id: input.campaignId, deletedAt: null },
    select: {
      status: true,
      // 마감 판정 — 카드·상세와 같은 도메인 함수(isCampaignClosed)를 본다.
      applicationEndAt: true,
      collectsApplicantTime: true,
      requiredSocials: true,
      // 인원 수집 여부·날짜 라벨이 타입에 따라 달라진다(applicationFieldConfig).
      campaignType: true,
      // 신청 한 건의 인원 상한 — 폼의 셀렉트 범위와 같은 근거로 서버가 재검증한다.
      baseHeadcount: true,
      // 캠페인별 추가 수집 필드 정의 — 답변 검증·재조립의 근거다.
      extraApplicationFields: true,
      // 이용 가능 기간 · 이용 불가 날짜 — 신청 날짜의 제약.
      visitPeriodStartAt: true,
      visitPeriodEndAt: true,
      visitBlockedDates: true,
    },
  });
  if (!campaign) return { ok: false, error: '캠페인을 찾을 수 없습니다.' };
  if (campaign.status !== 'active') {
    return { ok: false, error: '현재 모집 중인 캠페인이 아닙니다.' };
  }
  // 위 검사와 사유가 다르다: 저건 승인 전(pending_review)·거절된 캠페인을 막고, 이건
  // 승인돼 열려 있지만 **신청 종료일이 지난** 캠페인을 막는다. 종료일 경과는 DB status를
  // 바꾸지 않는 파생 판정이라(크론 없음) 여기서 보지 않으면 그대로 접수된다.
  // 고를 날짜가 남지 않은 캠페인(하한 이후 이용 가능 기간이 없음)도 같은 마감이다.
  if (
    isCampaignClosed(
      {
        status: campaign.status,
        applicationEndAt: campaign.applicationEndAt
          ? toDateString(campaign.applicationEndAt)
          : undefined,
        visitWindow: visitWindowFromColumns(campaign),
      },
      kstToday(),
    )
  ) {
    return { ok: false, error: '신청이 마감된 캠페인입니다.' };
  }

  // 인원·날짜 라벨 규칙은 캠페인 타입이 정하므로 캠페인을 읽은 뒤에 본다.
  const { visitDateLabel } = applicationFieldConfig(campaign.campaignType);
  // 인원 규칙(수집 여부·1명 이상·기준인원 상한)은 폼·수정 창과 같은 함수로 본다.
  // 신규 신청이라 priorTotal은 주지 않는다 — 항상 현재 기준인원을 따른다.
  const headcountError = validateApplicationHeadcount(campaign, input);
  if (headcountError) return { ok: false, error: headcountError };

  // 캠페인별 추가 수집 필드. **클라이언트가 보낸 답변 목록을 그대로 믿지 않는다** —
  // 정의를 기준으로 초안으로 되돌린 뒤 같은 검증 함수를 다시 돌리고, 저장 형태도 서버가
  // 다시 만든다(정의에 없는 fieldId, 필수 누락, 선택지 밖 인덱스가 걸러진다).
  // 라벨은 한국어로 해석한다 — 서버 에러 문구는 어드민·로그 기준이 한국어다.
  const extraFields = parseExtraApplicationFields(campaign.extraApplicationFields);
  const extraDrafts = extraAnswerDrafts(
    extraFields,
    // 소유자 폴더 밖의 첨부 경로는 버린다 — 남기면 열리지도 않는 파일 이름만 저장돼
    // 검수자를 오해시킨다. 경로 규칙이 `{ownerProfileId}/…`라 접두사로 가른다.
    retainOwnedExtraAnswerFiles(parseExtraApplicationAnswers(input.extraAnswers), profile.id),
  );
  const answerError = validateExtraApplicationAnswers(extraFields, extraDrafts, (f) => f.label.ko);
  if (answerError) return { ok: false, error: answerError };
  const extraAnswers = toExtraApplicationAnswers(extraFields, extraDrafts);

  // 지난 일정·이용 불가 날짜로는 신청할 수 없다. 폼(달력·시간 선택)도 같은 규칙으로
  // 막지만 서버가 1차 방어선이므로 여기서 다시 본다. 기준은 항상 KST — 클라이언트
  // 타임존을 믿으면 해외 접속자와 판정이 어긋난다.
  //
  // 예전엔 이 판정이 application-changes.ts에 문구까지 같은 복사본으로 또 있었다.
  // 갈리면 폼은 통과했는데 저장이 거절되는 사고가 나므로 도메인 모듈 하나로 모았다.
  const scheduleError = validateVisitSchedule({
    visitDate: input.visitDate,
    applicantTime: input.applicantTime,
    collectsApplicantTime: campaign.collectsApplicantTime,
    window: visitWindowFromColumns(campaign),
    visitDateLabel,
  });
  if (scheduleError) return { ok: false, error: scheduleError };

  // 이 캠페인에 낸 가장 최근 지원건으로 처리를 정한다(reapplyMode). 리턴 승인까지
  // 끝난 참여 뒤의 재지원은 새 행이고, 검토 대기 단계에서 본인이 취소한 건은 그 행을
  // 되살린다. 소셜 수집(외부 호출) 전에 보고 재신청 불가면 여기서 끊는다.
  const latestApplication = await prisma.application.findFirst({
    where: { campaignId: input.campaignId, influencerId: profile.id },
    orderBy: { appliedAt: 'desc' },
    select: {
      id: true,
      status: true,
      changes: { orderBy: { createdAt: 'desc' }, take: 1, select: { type: true } },
    },
  });
  const mode = reapplyMode(
    latestApplication && {
      status: latestApplication.status,
      latestChangeType: latestApplication.changes[0]?.type,
    },
  );
  if (mode === 'blocked') {
    return { ok: false, error: '이미 이 캠페인에 지원하셨습니다.' };
  }
  // 되살릴 행. 'new'면 이전 행이 있어도(끝난 참여) 손대지 않는다.
  const revivedApplication = mode === 'revive' ? latestApplication : null;

  // 소셜 채널. 회원 프로필(「내 정보」)이 정본이다(applicationSocialSlots).
  //   - 등록된 채널은 클라이언트가 보낸 값을 보지 않는다 — 폼에서 읽기 전용이지만
  //     요청을 직접 만들면 다른 URL을 끼울 수 있다. 필수 채널이면 형식만 다시 보고
  //     (실재·지표는 크론 몫), 맞지 않으면 내 정보에서 다시 등록하라고 막는다.
  //   - 비어 있는 필수 채널만 이번 입력을 받아 검증(형식+실재)한 뒤 프로필에 채운다.
  // 신청 건에는 소셜 정보를 남기지 않는다 — 지원자 화면은 프로필의 현재 값을 읽는다.
  const existing = await prisma.influencer.findUnique({
    where: { id: profile.id },
    select: { blogUrl: true, instagramUrl: true, youtubeUrl: true, verifiedSocials: true },
  });
  const slots = applicationSocialSlots(campaign.requiredSocials, {
    blog: existing?.blogUrl,
    instagram: existing?.instagramUrl,
    youtube: existing?.youtubeUrl,
  });
  const blocking = blockingRegisteredSlots(slots)[0];
  if (blocking) return { ok: false, error: reregisterSocialMessage(blocking.platform) };

  const inputUrls: Record<SocialPlatform, string> = {
    blog: normalizeSocialUrl(input.blogUrl ?? ''),
    instagram: normalizeSocialUrl(input.instagramUrl ?? ''),
    youtube: normalizeSocialUrl(input.youtubeUrl ?? ''),
  };
  const inputSlots = slots.filter((s) => s.kind === 'input');
  // 외부 조회 전에 누락·형식부터 전부 본다.
  for (const { platform } of inputSlots) {
    const url = inputUrls[platform];
    if (!url) return { ok: false, error: `${SOCIAL_PLATFORM_LABEL[platform]} URL을 입력해주세요.` };
    const formatError = socialUrlFormatError(platform, url);
    if (formatError) return { ok: false, error: formatError };
  }
  // 실재 확인(트랜잭션 밖 — 외부 호출이 DB 트랜잭션을 잡지 않게). 새 URL이라 조회에
  // 실패하면 재시도를 안내하며 막는다(collectSocialForSubmit).
  const profileMap: VerifiedSocialMap = asVerifiedSocialMap(existing?.verifiedSocials);
  const profileFill: { blogUrl?: string; instagramUrl?: string; youtubeUrl?: string } = {};
  for (const { platform } of inputSlots) {
    const url = inputUrls[platform];
    const collected = await collectSocialForSubmit(platform, url);
    if (!collected.ok) return { ok: false, error: collected.error };
    profileFill[`${platform}Url`] = url;
    profileMap[platform] = collected.verified;
  }
  const profileHasFill = Object.keys(profileFill).length > 0;

  // 재신청 이력에 남길 신청 내용 스냅샷. 연락처는 프로필 값이 정본이다.
  const snapshot: ApplicationSnapshot = {
    visitDate: input.visitDate,
    applicantTime: campaign.collectsApplicantTime ? (input.applicantTime ?? null) : null,
    numAdults: input.numAdults,
    numChildren: input.numChildren,
    phone: profile.phone,
  };

  const applicationData = {
    visitDate: new Date(input.visitDate),
    applicantTime: campaign.collectsApplicantTime ? input.applicantTime : null,
    numAdults: input.numAdults,
    numChildren: input.numChildren,
    status: 'pending' as const,
    // 서버가 정의 기준으로 다시 만든 답변 — 클라이언트가 보낸 배열이 아니다.
    extraAnswers: extraAnswers as unknown as Prisma.InputJsonValue,
  };

  try {
    await prisma.$transaction(async (tx) => {
      // 재신청은 **첫 문장에서** 취소된 행을 조건부로 되살린다. 위의 reapplyMode는
      // 트랜잭션 밖에서 읽은 값이라, 두 번 누른 재신청이 둘 다 통과해 행을 두 번 덮고
      // reapply 이력을 두 줄 남겼다. 진 쪽은 행 잠금을 기다렸다가 0건이 되어
      // StaleApplicationError로 빠진다(전이 액션과 같은 장치·같은 잠금 순서).
      // 되살리는 행은 "검토 대기에서 본인이 취소한" 건뿐이라(reapplyMode) 확정·리턴
      // 관련 컬럼은 모두 기본값 상태다. 신청일만 지금으로 새로 찍어 어드민 목록의
      // 최신순 정렬이 실제 신청 시점을 따라가게 한다 — 이 값이 "가장 최근 지원건"
      // 판정의 기준이기도 하다.
      if (revivedApplication) {
        await claimApplicationStatus(tx, revivedApplication.id, 'cancelled', {
          ...applicationData,
          appliedAt: new Date(),
        });
      }

      // 첫 신청 = 온보딩: Influencer 행이 없으면 이번에 받은 채널로 생성. 이미 있으면
      // 비어 있던 필수 채널만 채우고(기존 URL/인증 보존), 채운 게 없으면 손대지 않는다.
      await tx.influencer.upsert({
        where: { id: profile.id },
        create: {
          id: profile.id,
          ...profileFill,
          verifiedSocials: profileMap as unknown as Prisma.InputJsonValue,
        },
        update: profileHasFill
          ? { ...profileFill, verifiedSocials: profileMap as unknown as Prisma.InputJsonValue }
          : {},
      });

      if (revivedApplication) {
        await recordApplicationChange(
          {
            applicationId: revivedApplication.id,
            type: 'reapply',
            status: 'approved',
            after: snapshot,
          },
          tx,
        );
        return;
      }

      // 첫 지원, 또는 리턴 승인까지 끝난 참여 뒤의 재지원. 재지원도 첫 지원과 같은
      // 새 행이다 — 지난 참여 행은 리턴 콘텐츠·이력과 함께 그대로 남는다.
      await tx.application.create({
        data: { campaignId: input.campaignId, influencerId: profile.id, ...applicationData },
      });
    });
  } catch (e) {
    // P2002 — applications_one_open_per_campaign_influencer(끝나지 않은 행은 한 쌍에
    // 하나). 동시에 온 두 지원이 둘 다 "새 행" 판정을 받고 INSERT한 경우의 진 쪽이다.
    // StaleApplicationError — 동시에 온 재신청 중 진 쪽(위 claimApplicationStatus).
    if (
      (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') ||
      e instanceof StaleApplicationError
    ) {
      return { ok: false, error: '이미 이 캠페인에 지원하셨습니다.' };
    }
    // 에러 객체를 통째로 찍지 않는다 — 이 트랜잭션의 인자에는 지원자가 자유 입력한
    // extraAnswers가 들어 있다(errorKind 참고).
    console.error('[applyToCampaignAction] failed', {
      campaignId: input.campaignId,
      influencerId: profile.id,
      kind: errorKind(e),
    });
    return { ok: false, error: '지원 처리 중 오류가 발생했습니다.' };
  }

  revalidatePath('/');
  await revalidateAdminArea();
  return { ok: true };
}

export type ConfirmParticipationResult = { ok: true } | { ok: false; error: string };

// Influencer re-confirms participation from their mypage after being selected
// (and notified via the 선정 안내 알림톡). Only the applicant themself can
// confirm, and only from `selected`.
//
// 착지 상태는 캠페인 타입이 정한다 — 체험단은 `confirmed`(이후 관리자가 체험 시작으로
// 넘긴다), 기자단은 곧장 `awaiting_return`이라 확정하는 순간 콘텐츠를 낼 수 있다.
// 매너온도 변화는 어느 쪽도 없다(selected → awaiting_return도 델타가 없다).
export async function confirmParticipationAction(input: {
  applicationId: string;
  // 캠페인이 정의한 확정 정보 답변. 클라이언트 배열을 그대로 믿지 않고 정의를 기준으로
  // 초안으로 되돌린 뒤 같은 검증을 다시 돌리고 저장 형태도 서버가 만든다(신청과 같은 규약).
  // 정의가 없는 캠페인이면 생략해도 된다.
  confirmationAnswers?: unknown;
}): Promise<ConfirmParticipationResult> {
  const profile = await requireProfile();
  if (profile.role !== 'influencer') {
    return { ok: false, error: '인플루언서 계정만 참여를 확정할 수 있습니다.' };
  }

  const app = await prisma.application.findFirst({
    where: { id: input.applicationId, influencerId: profile.id },
    select: {
      id: true,
      status: true,
      campaignId: true,
      // 착지 상태와 리턴 마감일이 둘 다 여기서 나온다.
      visitDate: true,
      campaign: {
        select: { campaignType: true, paidArticleFee: true, extraConfirmationFields: true },
      },
    },
  });
  if (!app) return { ok: false, error: '신청을 찾을 수 없습니다.' };

  // 확정정보를 정의한 캠페인이면 곧장 확정되지 않고 관리자 검토를 거친다.
  const confirmFields = parseExtraApplicationFields(app.campaign.extraConfirmationFields);
  const needsReview = confirmationNeedsReview(confirmFields, false);

  const target = statusAfterConfirmation(app.campaign.campaignType, needsReview);
  // 이미 확정을 넘긴 건. 기자단은 confirmed에 머물지 않으므로 상태 이름 하나로
  // 판정할 수 없다 — "확정 경계를 이미 넘었는가"로 본다.
  if (isConfirmedOrLater(app.status)) {
    return { ok: false, error: '이미 참여를 확정한 신청입니다.' };
  }
  if (
    !canTransition(app.status, target, app.campaign.campaignType, campaignPaysFee(app.campaign))
  ) {
    return { ok: false, error: '선정된 신청만 참여 확정이 가능합니다.' };
  }
  // 이용일 3일 전 23:59가 확정 기한이다(체험 흐름만). 버튼이 안내 창으로 돌리지만 창을
  // 열어 둔 채 자정이 지날 수 있어 여기서 다시 본다. 기한이 지난 건은 자정 cron이
  // 취소하므로, 여기 걸리는 건 관리자가 이용일을 기한 안쪽으로 옮긴 건 정도다 —
  // 그 건은 관리자가 대행 확정한다.
  if (
    isConfirmDeadlinePassed(app.campaign.campaignType, app.visitDate.toISOString().slice(0, 10))
  ) {
    return { ok: false, error: '참여 확정 기한이 지났습니다. 1:1 문의로 알려주세요.' };
  }

  // 신청 액션과 같은 4줄 관용구 — 클라이언트가 보낸 배열을 저장하지 않고, 정의 기준으로
  // 초안을 되만든 뒤 검증하고 저장 형태를 서버가 조립한다.
  const confirmDrafts = extraAnswerDrafts(
    confirmFields,
    retainOwnedExtraAnswerFiles(
      parseExtraApplicationAnswers(input.confirmationAnswers),
      profile.id,
    ),
  );
  const confirmError = validateExtraApplicationAnswers(
    confirmFields,
    confirmDrafts,
    (f) => f.label.ko,
  );
  if (confirmError) return { ok: false, error: confirmError };

  // 읽은 상태 그대로일 때만 확정한다. 자정 크론이 기한 경과로 막 취소한 건이나
  // 관리자가 같은 순간 대행 확정한 건을 덮어쓰지 않는다 — 특히 대행 확정(빈 확정 정보)
  // 뒤에 이 쓰기가 오면 그 반대 방향으로 답변이 바뀐다(lib/application-transition.ts).
  const committed = await runTransition((tx) =>
    claimApplicationStatus(
      tx,
      app.id,
      app.status,
      confirmationUpdate({
        campaignType: app.campaign.campaignType,
        visitDate: app.visitDate,
        byAdmin: false,
        confirmationAnswers: toExtraApplicationAnswers(confirmFields, confirmDrafts),
        needsReview,
      }),
    ),
  );
  if (!committed.ok) {
    revalidatePath(`/me/applications/${app.id}`);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  revalidatePath('/me');
  revalidatePath(`/me/applications/${app.id}`);
  await revalidateAdminArea();
  return { ok: true };
}
