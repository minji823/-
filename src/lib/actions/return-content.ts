'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { sendReturnApprovedAlimtalk, sendReturnRejectedAlimtalk } from '@/lib/aligo';
import { notify } from '@/lib/application-notify';
import {
  claimApplicationStatus,
  runTransition,
  STALE_APPLICATION_MESSAGE,
} from '@/lib/application-transition';
import { voidPendingScheduleChanges } from '@/lib/audit/application-change';
import { canManageCampaign, requireAdminOrBrand, requireProfile } from '@/lib/auth';
import {
  campaignPaysFee,
  canAdminAdjustSchedule,
  canTransition,
  endOfKstDate,
  formatKstDueDate,
  isOwnedStoragePath,
  isVideoMedia,
  mannerScoreDeltaForTransition,
  parseReturnDocuments,
  REASON_MAX_LENGTH,
  requiredReturnDocuments,
  RETURN_CAPTURE_LABEL,
  RETURN_CAPTURE_MAX_COUNT,
  RETURN_DOCUMENT_LABEL,
  RETURN_DOCUMENT_MAX_COUNT,
  RETURN_LINK_MAX_COUNT,
  RETURN_MEDIA_IMAGE_LABEL,
  RETURN_MEDIA_IMAGE_MAX_COUNT,
  RETURN_MEDIA_VIDEO_LABEL,
  RETURN_MEDIA_VIDEO_MAX_COUNT,
  returnCapturesRequired,
  returnMediaAllowed,
  sanitizeStoredFile,
  sanitizeStoredFiles,
  tooLongMessage,
  withObjectParticle,
  type CampaignType,
  type PaidArticleKind,
  type ReturnCapture,
  type ReturnDocument,
  type ReturnLink,
  type ReturnMedia,
} from '@/lib/domain';
import { applyMannerDelta } from '@/lib/manner-score';
import { prisma } from '@/lib/prisma';
import { resolveStoredMediaMetadata } from '@/lib/storage/return-media';

import { revalidateAdminArea } from './revalidate';

export interface SubmitReturnLinkInput {
  url: string;
  // 자기신고값 — 제출을 막지는 않는다. 체크하지 않은 제출도 그대로 받아
  // 검수자가 표기 누락으로 판단할 근거로 남긴다.
  bannerInserted: boolean;
  // 상단 노출 캡쳐(상단 노출형 기자단만). 그 외 타입은 폼에 칸이 없으므로 서버가 버린다.
  captures?: ReturnCapture[];
}

export interface SubmitReturnContentInput {
  applicationId: string;
  // 제출하는 후기 글들. 최소 1건, 최대 RETURN_LINK_MAX_COUNT건.
  links: SubmitReturnLinkInput[];
  // 함께 제출하는 **정산 서류**(기자단 캠페인만). 업로드는 파일 선택 시점에 이미
  // 끝나 있고 여기 오는 것은 그 결과 메타데이터다. 무엇이 필수인지는 캠페인 타입이
  // 정한다 — requiredReturnDocuments 참고.
  documents?: ReturnDocument[];
  // 함께 제출하는 **체험 사진·영상**(체험단 계열만, 선택). 사진 칸·영상 칸이 나뉘어
  // 있지만 저장은 한 배열이다 — 구분은 mimeType이 한다(isVideoMedia).
  media?: ReturnMedia[];
}

export type SubmitResult = { ok: true } | { ok: false; error: string };
// stale — 검수 화면이 본 제출본이 더는 현재가 아니다(제출자 수정·이미 검수됨).
// 화면을 닫아 다시 열게 한다.
export type ReviewResult = { ok: true } | { ok: false; error: string; stale?: boolean };

export interface ReviewReturnContentInput {
  applicationId: string;
  decision: 'approve' | 'reject';
  reviewNote?: string;
  // 검수 화면이 보여 준 제출본의 submittedAt(ISO). 그 사이 제출자가 고쳤으면 값이
  // 달라져 검수가 거절된다 — reviewReturnContentAction 참고.
  expectedSubmittedAt: string;
}

type CampaignForReturn = {
  campaignType: CampaignType;
  paidArticleKind: PaidArticleKind | null;
};

type NormalizedReturnSubmission =
  | { ok: true; links: ReturnLink[]; documents: ReturnDocument[]; media: ReturnMedia[] }
  | { ok: false; error: string };

// 제출·수정 공통 입력 검증. 첫 제출·재제출(submitReturnContentAction)과 검수 대기 중
// 수정(editReturnContentAction)이 **같은 규칙**을 쓴다 — 수정 경로가 느슨하면 제출 때
// 막힌 내용(필수 서류 누락·캡쳐 0장·상한 초과)을 수정으로 우회할 수 있다.
function normalizeReturnSubmission(
  input: Pick<SubmitReturnContentInput, 'links' | 'documents' | 'media'>,
  profileId: string,
  campaign: CampaignForReturn,
  // 정산 서류를 받는 제출인지. 첫 제출·재제출은 지금 캠페인 설정(campaignPaysFee)을,
  // 검수 대기 중 수정은 **원래 제출이 서류를 냈는지**를 넘긴다 — editReturnContentAction 참고.
  requiresDocuments: boolean,
): NormalizedReturnSubmission {
  // URL 검증. **몇 번째 링크인지 반드시 밝힌다** — 10개까지 낼 수 있는 폼에서
  // "URL이 올바르지 않습니다"만 뜨면 어디를 고쳐야 하는지 알 수 없다.
  if (input.links.length === 0) {
    return { ok: false, error: '후기 URL을 최소 1개 입력해주세요.' };
  }
  if (input.links.length > RETURN_LINK_MAX_COUNT) {
    return {
      ok: false,
      error: `후기 URL은 최대 ${RETURN_LINK_MAX_COUNT}개까지 제출할 수 있습니다.`,
    };
  }
  const urls: string[] = [];
  for (const [i, link] of input.links.entries()) {
    const url = link.url.trim();
    if (!url) return { ok: false, error: `${i + 1}번째 후기 URL을 입력해주세요.` };
    if (!/^https?:\/\//i.test(url)) {
      return {
        ok: false,
        error: `${i + 1}번째 후기 URL은 http:// 또는 https://로 시작해야 합니다.`,
      };
    }
    // 같은 글을 두 번 세면 캡쳐·키워드 검사가 중복되고 검수자가 건수를 오해한다.
    if (urls.some((u) => u.toLowerCase() === url.toLowerCase())) {
      return { ok: false, error: `${i + 1}번째 후기 URL이 앞의 것과 같습니다.` };
    }
    urls.push(url);
  }

  // 서류·캡쳐·사진·영상 모두: 클라이언트가 보낸 목록은 믿지 않는다. 소유자 폴더
  // 접두사로 다시 걸러(남의 경로를 실어 보내도 여기서 떨어진다) 개수를 다시 센다.
  const owns = (path: string) => isOwnedStoragePath(path, profileId);
  // 메타데이터도 다시 만든다(sanitizeStoredFile) — 클라이언트가 되돌려 보낸 객체를
  // 그대로 저장하면 size에 문자열·소수가 실려 보관량 크론이 깨지고, 모르는 키가 쌓인다.
  const ownedFiles = (raw: unknown) => sanitizeStoredFiles(raw).filter((f) => owns(f.path));

  const required = requiredReturnDocuments(requiresDocuments);
  const documents: ReturnDocument[] = [];
  if (required.length > 0) {
    const owned = (input.documents ?? []).flatMap((d): ReturnDocument[] => {
      const file = sanitizeStoredFile(d);
      return file && owns(file.path) && d.docType in RETURN_DOCUMENT_LABEL
        ? [{ ...file, docType: d.docType }]
        : [];
    });
    for (const docType of required) {
      const label = RETURN_DOCUMENT_LABEL[docType];
      const picked = owned.filter((d) => d.docType === docType);
      if (picked.length === 0) {
        return { ok: false, error: `${withObjectParticle(label)} 첨부해주세요.` };
      }
      // 폼이 상한에서 추가 버튼을 잠그지만 서버가 1차 방어선이다.
      const max = RETURN_DOCUMENT_MAX_COUNT[docType];
      if (picked.length > max) {
        return { ok: false, error: `${label}은(는) 최대 ${max}개까지 첨부할 수 있습니다.` };
      }
      documents.push(...picked);
    }
  }

  // 캡쳐는 링크마다. 칸이 없는 타입이면 클라이언트가 뭘 보내든 버린다.
  const wantsCaptures = returnCapturesRequired(campaign.campaignType, campaign.paidArticleKind);
  const links: ReturnLink[] = [];
  for (const [i, link] of input.links.entries()) {
    if (!wantsCaptures) {
      links.push({ url: urls[i], bannerInserted: link.bannerInserted, captures: [] });
      continue;
    }
    const owned = ownedFiles(link.captures);
    if (owned.length > RETURN_CAPTURE_MAX_COUNT) {
      return {
        ok: false,
        error: `${i + 1}번째 링크의 ${RETURN_CAPTURE_LABEL}는 최대 ${RETURN_CAPTURE_MAX_COUNT}장까지 첨부할 수 있습니다.`,
      };
    }
    links.push({ url: urls[i], bannerInserted: link.bannerInserted, captures: owned });
  }
  // 상단 노출형은 노출이 계약 조건이라 증빙이 하나도 없는 제출은 받지 않는다.
  // 다만 **링크마다** 요구하지는 않는다 — 여러 글 중 일부만 상단에 오르는 것이 정상이다.
  if (wantsCaptures && links.every((l) => l.captures.length === 0)) {
    return {
      ok: false,
      error: `${withObjectParticle(RETURN_CAPTURE_LABEL)} 최소 1장 첨부해주세요.`,
    };
  }

  // 체험 사진·영상 — 체험단 계열만. 칸이 없는 타입이면 클라이언트가 뭘 보내든 버린다
  // (기자단의 상단 노출 이미지는 위 captures가 이미 받았다).
  //
  // **최소 개수를 요구하지 않는다** — 선택 항목이라 하나도 없는 제출이 정상이다.
  const media: ReturnMedia[] = [];
  if (returnMediaAllowed(campaign.campaignType)) {
    const owned = ownedFiles(input.media);
    const countError = mediaCountError(owned);
    if (countError) return { ok: false, error: countError };
    media.push(...owned);
  }

  return { ok: true, links, documents, media };
}

// 폼이 칸마다 상한에서 추가 버튼을 잠그지만 서버가 1차 방어선이다. 종류별로 따로 세는
// 이유는 상한이 따로이기 때문 — 합쳐 세면 영상 10개를 낸 사람이 사진을 한 장도 못 넣는다.
function mediaCountError(media: ReturnMedia[]): string | null {
  const videoCount = media.filter((m) => isVideoMedia(m.mimeType)).length;
  const imageCount = media.length - videoCount;
  if (imageCount > RETURN_MEDIA_IMAGE_MAX_COUNT) {
    return `${RETURN_MEDIA_IMAGE_LABEL}은(는) 최대 ${RETURN_MEDIA_IMAGE_MAX_COUNT}장까지 첨부할 수 있습니다.`;
  }
  if (videoCount > RETURN_MEDIA_VIDEO_MAX_COUNT) {
    return `${RETURN_MEDIA_VIDEO_LABEL}은(는) 최대 ${RETURN_MEDIA_VIDEO_MAX_COUNT}개까지 첨부할 수 있습니다.`;
  }
  return null;
}

// 정규화한 미디어의 크기·형식을 스토리지 실제 값으로 바꾸고(resolveStoredMediaMetadata)
// 개수를 실제 형식 기준으로 다시 센다 — 영상을 사진이라 말해 사진 칸으로 넣은 경우다.
async function withStoredMedia(
  profileId: string,
  media: ReturnMedia[],
): Promise<{ ok: true; media: ReturnMedia[] } | { ok: false; error: string }> {
  const resolved = await resolveStoredMediaMetadata(profileId, media);
  if (!resolved.ok) return resolved;
  const countError = mediaCountError(resolved.media);
  return countError ? { ok: false, error: countError } : resolved;
}

// Prisma의 Json 입력 타입은 인덱스 시그니처를 요구해 도메인 인터페이스 배열을
// 직접 받지 않는다 — 1:1 문의 첨부(createInquiryAction)와 같은 캐스트를 쓴다.
const toJson = (value: readonly unknown[]) => value as unknown as Prisma.InputJsonValue;

// Influencer submits a return-content URL for their own application. The
// application must be in awaiting_return; this also moves it to
// under_review so the admin/brand sees it in their queue.
export async function submitReturnContentAction(
  input: SubmitReturnContentInput,
): Promise<SubmitResult> {
  const profile = await requireProfile();

  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: {
      influencerId: true,
      status: true,
      campaignId: true,
      contentDueAt: true,
      // 요구 서류는 캠페인 타입·기자단 종류가 정한다.
      campaign: { select: { campaignType: true, paidArticleKind: true, paidArticleFee: true } },
      // 재제출이면 이 행을 이력으로 옮긴 뒤 덮어쓴다.
      returnContent: true,
      // 몇 번째 제출인지 세기 위해 기존 이력 건수만 읽는다.
      _count: { select: { returnHistory: true } },
    },
  });
  if (!application) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  if (application.influencerId !== profile.id) {
    return { ok: false, error: '본인의 신청에만 후기를 제출할 수 있습니다.' };
  }
  if (application.status !== 'awaiting_return') {
    return { ok: false, error: '지금은 후기를 제출할 수 있는 단계가 아닙니다.' };
  }
  // **마감 경과는 제출을 막지 않는다** (2026-08-24 결정). 예전에는 여기서 거절하고
  // 고객센터로 보냈지만, 실제 운영에서 그 문의가 하는 일은 "마감일을 미뤄 폼을 다시
  // 열어달라"뿐이었다 — 관리자·인플루언서 양쪽에 왕복 한 번을 더 얹으면서 회수는
  // 오히려 늦어졌다. 늦게 들어온 건은 어드민 검수 화면의 「기한 경과 제출」로
  // 드러나고(isLateReturnSubmission), 불이익은 매너 온도 수동 조정이 담당한다.
  if (
    !canTransition(
      application.status,
      'under_review',
      application.campaign.campaignType,
      campaignPaysFee(application.campaign),
    )
  ) {
    // Defensive — covered by the explicit awaiting_return check above, but
    // keep the state machine the single source of truth.
    return { ok: false, error: '상태 전이가 허용되지 않습니다.' };
  }

  const normalized = normalizeReturnSubmission(
    input,
    profile.id,
    application.campaign,
    campaignPaysFee(application.campaign),
  );
  if (!normalized.ok) return normalized;
  const stored = await withStoredMedia(profile.id, normalized.media);
  if (!stored.ok) return stored;
  const { links, documents } = normalized;
  const { media } = stored;

  const previous = application.returnContent;

  const committed = await runTransition(async (tx) => {
    // 첫 문장 — 아직 리턴 대기일 때만 제출을 받는다. 관리자가 같은 순간 취소한 건을
    // under_review로 되살리던 자리다(lib/application-transition.ts). 이 문장이 지면
    // 아래 이력·제출본 쓰기도 함께 되돌아간다.
    await claimApplicationStatus(tx, input.applicationId, application.status, {
      status: 'under_review',
    });

    // 검수 단계로 넘어가 더는 일정을 손댈 수 없으면 대기 중인 일정 변경 요청을 닫는다.
    // 기자단은 리턴 대기에서도 일정 변경을 받으므로, 닫지 않으면 승인도 거절도 할 수
    // 없는 요청이 어드민 알림에 남거나 검수 중인 건의 일정이 승인으로 바뀐다
    // (관리자 전이 transitionApplicationAction과 같은 규칙).
    if (!canAdminAdjustSchedule('under_review', application.campaign.campaignType)) {
      await voidPendingScheduleChanges(input.applicationId, tx);
    }

    // 재제출이면 지금 있는 제출본을 이력으로 먼저 옮긴다. 옮기지 않고 덮어쓰면
    // 무엇을 왜 다시 냈는지(반려 사유·그때 낸 서류)가 사라진다.
    if (previous) {
      await tx.returnContentHistory.create({
        data: {
          applicationId: input.applicationId,
          attempt: application._count.returnHistory + 1,
          links: previous.links as Prisma.InputJsonValue,
          documents: previous.documents as Prisma.InputJsonValue,
          media: previous.media as Prisma.InputJsonValue,
          submittedAt: previous.submittedAt,
          reviewStatus: previous.status,
          reviewNote: previous.reviewNote,
          reviewedAt: previous.reviewedAt,
        },
      });
    }

    await tx.returnContent.upsert({
      where: { applicationId: input.applicationId },
      create: {
        applicationId: input.applicationId,
        links: toJson(links),
        status: 'submitted',
        documents: toJson(documents),
        media: toJson(media),
      },
      update: {
        links: toJson(links),
        status: 'submitted',
        reviewNote: null,
        // 재제출 때도 서류를 다시 받는다 — 이전 제출분을 남겨두면 반려 사유가
        // 서류였을 때 고친 것이 반영되지 않는다. 사진·영상도 같은 이유로 매번 받는다.
        documents: toJson(documents),
        media: toJson(media),
        // **타임스탬프도 반드시 다시 찍는다.** @default(now())는 create에만 걸리므로
        // 빼면 몇 번을 다시 내도 submittedAt이 첫 제출 시각에 얼어붙어(어드민 검수
        // 화면·제출 기록이 전부 그 시각을 표시) 직전 반려의 reviewedAt이 미검수
        // 제출본에 그대로 남는다.
        submittedAt: new Date(),
        reviewedAt: null,
        // 새 회차는 아직 고친 적이 없다 — 직전 회차의 수정 표시를 물려받지 않게 한다.
        editedAt: null,
      },
    });
  });
  if (!committed.ok) {
    revalidatePath(`/me/applications/${input.applicationId}`);
    return { ok: false, error: STALE_APPLICATION_MESSAGE };
  }

  // 밀려난 제출본의 서류·캡쳐·사진·영상은 **지우지 않는다** — 이력에서 그대로 열어봐야
  // 하고, 고아 정리 대상도 아니다: submittedDocumentPaths가 이력의 documents와
  // links[].captures를, submittedMediaPaths가 이력의 media를 각각 훑는다(버킷이 달라
  // 참조원 수집기도 둘이다).

  await revalidateAdminArea();
  revalidatePath('/me');
  return { ok: true };
}

// 검수 대기(리턴 검수 중) 동안 제출자가 제출 내용을 고친다 (2026-11-20 운영 요청).
// 후기 링크를 잘못 넣었거나 파일을 잘못 첨부한 건을 1:1 문의 없이 직접 정정하게 한다.
//
// 재제출과의 차이 — **회차를 늘리지 않고 이력도 남기지 않는다**(운영 결정: 수정 전
// 내용 미보관). 검수가 시작되기 전의 정정이라 "반려된 시도"가 아니고, 남기면
// 「지난 제출 기록」이 오타 정정으로 채워진다. 상태도 그대로 under_review다.
//
// submittedAt을 지금으로 다시 찍는다 — 「기한 경과 제출」은 마지막 수정 시각을 기준으로
// 본다(운영 결정). 마감 뒤에 고치면 늦은 제출로 표시된다. editedAt은 어드민에
// 「제출자 수정 …」을 띄우는 표식이다.
//
// 알림(관리자 알림·알림톡)은 보내지 않는다 — 운영 결정.
//
// 교체되어 빠진 파일은 여기서 지우지 않는다. 어디에서도 참조되지 않게 되므로 다음
// 업로드 때 고아 정리(24시간 유예)가 치운다 — 수정 전 내용을 남기지 않는다는 결정과
// 같은 결과이고, 저장 직후 지우는 것보다 경합(검수자가 막 연 서명 URL)에 안전하다.
export async function editReturnContentAction(
  input: SubmitReturnContentInput,
): Promise<SubmitResult> {
  const profile = await requireProfile();

  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: {
      influencerId: true,
      status: true,
      campaign: { select: { campaignType: true, paidArticleKind: true } },
      returnContent: { select: { status: true, documents: true } },
    },
  });
  if (!application) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  if (application.influencerId !== profile.id) {
    return { ok: false, error: '본인의 신청만 수정할 수 있습니다.' };
  }
  // 승인됐거나 재제출 요청으로 되돌아간 건은 여기서 고칠 수 없다 — 재제출은 기존 제출
  // 폼이 맡는다.
  if (application.status !== 'under_review' || application.returnContent?.status !== 'submitted') {
    return { ok: false, error: '리턴 검수 중일 때만 제출 내용을 수정할 수 있습니다.' };
  }

  // 서류 요구는 **지금 캠페인 설정이 아니라 원래 제출을 따른다.** 체험단·PRO의 원고료
  // 옵션은 운영 중에 켜고 끌 수 있는데(2026-11-27), 이미 낸 리턴은 다시 받지 않기로
  // 했다 — 설정을 따르면 옵션을 켠 뒤 URL 오타 하나 고치려는 사람에게 신분증을 요구하고,
  // 끈 뒤에는 수정 한 번에 제출된 서류가 빠져 버린다. 서류는 제출 시 3종이 모두
  // 검증되므로 하나라도 있으면 서류를 받은 제출이다.
  const submittedWithDocuments =
    parseReturnDocuments(application.returnContent.documents).length > 0;
  const normalized = normalizeReturnSubmission(
    input,
    profile.id,
    application.campaign,
    submittedWithDocuments,
  );
  if (!normalized.ok) return normalized;
  const stored = await withStoredMedia(profile.id, normalized.media);
  if (!stored.ok) return stored;
  const { links, documents } = normalized;
  const { media } = stored;

  const now = new Date();
  // 읽은 뒤 저장 사이에 관리자가 검수했으면 덮어쓰지 않는다 — 승인된 내용이 검수 없이
  // 바뀌게 된다. 조건부 update 한 번으로 확인과 쓰기를 묶는다.
  const { count } = await prisma.returnContent.updateMany({
    where: {
      applicationId: input.applicationId,
      status: 'submitted',
      application: { is: { status: 'under_review', influencerId: profile.id } },
    },
    data: {
      links: toJson(links),
      documents: toJson(documents),
      media: toJson(media),
      submittedAt: now,
      editedAt: now,
    },
  });
  if (count === 0) {
    return { ok: false, error: '리턴 검수 중일 때만 제출 내용을 수정할 수 있습니다.' };
  }

  await revalidateAdminArea();
  revalidatePath('/me');
  revalidatePath(`/me/applications/${input.applicationId}`);
  return { ok: true };
}

export interface UpdateContentDueDateInput {
  applicationId: string;
  // New deadline day (YYYY-MM-DD, the last allowed day). Stored as 24:00 KST.
  newDueDate: string;
}

// Admin/brand changes the return-content submission deadline. 리턴 대기 상태에서
// 언제든 마감일을 바꿀 수 있다. **폼을 다시 열기 위한 수단이 아니다** — 마감이
// 지나도 제출 폼은 열려 있으므로(2026-08-24 결정), 이 액션은 인플루언서와 협의해
// 정한 새 기한을 화면·독촉·「기한 경과 제출」 판정에 반영하는 용도다.
//
// 하한을 "오늘 이후"로 유지하는 이유: 이미 지난 날짜로 옮기면 그 순간 다시 경과
// 상태가 되어 협의 결과가 화면에 남지 않는다.
export async function updateContentDueDateAction(
  input: UpdateContentDueDateInput,
): Promise<SubmitResult> {
  const profile = await requireAdminOrBrand();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.newDueDate)) {
    return { ok: false, error: '마감일을 선택해주세요.' };
  }
  const newDueAt = endOfKstDate(input.newDueDate);
  if (Number.isNaN(newDueAt.getTime())) {
    return { ok: false, error: '유효한 마감일이 아닙니다.' };
  }
  if (newDueAt.getTime() <= Date.now()) {
    return { ok: false, error: '마감일은 오늘 이후여야 합니다.' };
  }

  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    include: { campaign: { select: { id: true, brandId: true } } },
  });
  if (!application) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, application.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  if (application.status !== 'awaiting_return') {
    return { ok: false, error: '리턴 대기 상태의 신청만 마감일을 변경할 수 있습니다.' };
  }

  // `returnReminderSentAt`도 비운다 — 마감이 미래로 밀렸는데 발송 플래그가 남아
  // 있으면 임박 알림톡이 영영 나가지 않는다(크론이 null인 건만 고른다). 일정 변경에
  // 따른 자동 재계산(scheduleDueDateUpdate)과 같은 처리다.
  await prisma.application.update({
    where: { id: input.applicationId },
    data: { contentDueAt: newDueAt, returnReminderSentAt: null },
  });

  await revalidateAdminArea();
  revalidatePath('/me');
  return { ok: true };
}

// Admin/brand reviews a submitted return content.
// approve → ReturnContent.status='approved', Application.status='completed'
// reject  → ReturnContent.status='rejected', Application.status='awaiting_return'
//           (bounces back so the influencer can resubmit)
// Both branches stamp reviewedAt and persist the optional reviewNote so the
// influencer sees the reason on /me.
export async function reviewReturnContentAction(
  input: ReviewReturnContentInput,
): Promise<ReviewResult> {
  const profile = await requireAdminOrBrand();

  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    include: {
      campaign: { select: { id: true, brandId: true, campaignType: true, paidArticleFee: true } },
      returnContent: true,
    },
  });
  if (!application) return { ok: false, error: '신청을 찾을 수 없습니다.' };
  if (!canManageCampaign(profile, application.campaign)) {
    return { ok: false, error: '이 캠페인을 관리할 권한이 없습니다.' };
  }
  if (!application.returnContent) {
    return { ok: false, error: '제출된 후기가 없습니다.' };
  }
  if (application.status !== 'under_review') {
    return { ok: false, error: '검수 대기 단계의 신청만 검수할 수 있습니다.' };
  }

  const nextAppStatus = input.decision === 'approve' ? 'completed' : 'awaiting_return';
  if (
    !canTransition(
      application.status,
      nextAppStatus,
      application.campaign.campaignType,
      campaignPaysFee(application.campaign),
    )
  ) {
    return { ok: false, error: '허용되지 않은 상태 전이입니다.' };
  }

  const nextRcStatus = input.decision === 'approve' ? 'approved' : 'rejected';
  const trimmedNote = input.reviewNote?.trim() || null;
  if (trimmedNote && trimmedNote.length > REASON_MAX_LENGTH) {
    return { ok: false, error: tooLongMessage('검수 메모', REASON_MAX_LENGTH) };
  }
  const scoreEvent = mannerScoreDeltaForTransition(application.status, nextAppStatus);

  const reviewed = await prisma.$transaction(async (tx) => {
    // 검수자가 **화면에서 본 제출본**에만 판정을 내린다. 검수 대기 중에는 제출자가
    // 내용을 고칠 수 있으므로(editReturnContentAction), 상세를 열어 둔 사이 바뀐
    // 내용을 보지도 않고 승인하는 일을 막는다. 수정은 submittedAt을 다시 찍으므로
    // 검수자가 본 submittedAt과 같은지로 판정한다. status 조건은 같은 건을 두 번
    // 검수하는 것(다른 탭·다른 검수자)도 함께 막는다.
    const { count } = await tx.returnContent.updateMany({
      where: {
        applicationId: input.applicationId,
        status: 'submitted',
        submittedAt: new Date(input.expectedSubmittedAt),
      },
      data: {
        status: nextRcStatus,
        reviewNote: trimmedNote,
        reviewedAt: new Date(),
        // 승인 건은 운영팀 구글 시트 기록 대기열에 올린다. 쓰는 것은 크론이다
        // (src/lib/return-sheet-sync.ts — 쓰는 주체를 하나로 둬 중복 기록을 막는다).
        // 예약 현황 시트의 그 신청 줄 링크 칸도 같은 방식이다(src/lib/reservation-sheet.ts).
        ...(input.decision === 'approve'
          ? { sheetSyncRequestedAt: new Date(), reservationSheetLinksRequestedAt: new Date() }
          : {}),
      },
    });
    if (count === 0) return false;
    await tx.application.update({
      where: { id: input.applicationId },
      data: { status: nextAppStatus },
    });
    if (scoreEvent) {
      // 단일 관문을 거친다 — 행 잠금으로 동시 갱신 유실을 막는다(lib/manner-score.ts).
      await applyMannerDelta(tx, application.influencerId, scoreEvent.delta);
    }
    return true;
  });
  if (!reviewed) {
    // 어드민 화면이 새 제출본을 다시 읽게 한다 — 검수자는 창을 다시 열어 바뀐 내용을
    // 보고 판정한다.
    await revalidateAdminArea();
    return {
      ok: false,
      error: '제출자가 제출 내용을 수정했거나 이미 검수된 건입니다. 다시 열어 확인해주세요.',
      stale: true,
    };
  }

  // 커밋 뒤 best-effort 발송. 확정정보 쪽은 승인·재제출이 둘 다 통보되는데 리턴 쪽만
  // 비어 있었다 — 검수 결과는 사용자가 보고 있지 않을 때 정해지는 값이라 통보가 없으면
  // 마이페이지를 다시 열어봐야만 안다. 특히 반려는 인플루언서가 무언가 해야 하는 일이다.
  if (input.decision === 'approve') {
    await notify(application.id, 'return-approved', (t) =>
      sendReturnApprovedAlimtalk({
        receiverPhone: t.receiverPhone,
        influencerName: t.influencerName,
        campaignTitle: t.campaignTitle,
        campaignTypeLabel: t.campaignTypeLabel,
        applicationId: application.id,
      }),
    );
  } else {
    // 마감은 이 액션이 건드리지 않으므로 기존 contentDueAt을 그대로 쓴다. 리마인더
    // 알림톡과 같은 표기(`YYYY-MM-DD 24:00까지`)를 써서 두 안내가 같은 날짜를 같은
    // 모양으로 말하게 한다.
    const dueDateText = application.contentDueAt
      ? `${formatKstDueDate(application.contentDueAt.toISOString())} 24:00까지`
      : '';
    await notify(application.id, 'return-rejected', (t) =>
      sendReturnRejectedAlimtalk({
        receiverPhone: t.receiverPhone,
        influencerName: t.influencerName,
        campaignTitle: t.campaignTitle,
        reason: trimmedNote ?? '',
        dueDateText,
        applicationId: application.id,
      }),
    );
  }

  await revalidateAdminArea();
  revalidatePath('/me');
  revalidatePath(`/me/applications/${application.id}`);
  return { ok: true };
}
