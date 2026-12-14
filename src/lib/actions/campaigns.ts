'use server';

import { Prisma } from '@prisma/client';
import { revalidatePath, updateTag } from 'next/cache';

import { canManageCampaign, requireAdmin, requireAdminOrBrand } from '@/lib/auth';
import type {
  CampaignExtraScheduleInput,
  CampaignExtraSectionInput,
  CampaignType,
  City,
  ExtraApplicationFieldInput,
  PaidArticleKind,
  ReservationSheetCategory,
  SocialPlatform,
  Theme,
  VisitWindow,
} from '@/lib/domain';
import {
  applicationFieldConfig,
  CAMPAIGN_DETAIL_IMAGE_MAX,
  CONFIRMATION_FIELD_NOUN,
  CONTENT_GUIDE_SUMMARY_MAX_LENGTH,
  EXTRA_CONFIRMATION_FIELD_MAX,
  IN_PROGRESS_STATUSES,
  isCampaignExtraScheduleBlank,
  isCampaignExtraSectionBlank,
  isExtraApplicationFieldBlank,
  isPaidArticle,
  isReservationCampaignType,
  isThemeAllowedForCampaignType,
  isValidDateOnly,
  isVisitDateOutsideWindow,
  isVisitWindowRestricted,
  normalizeHashtags,
  normalizeKeywords,
  normalizeVisitWindow,
  RESERVATION_SHEET_CATEGORIES,
  toCampaignExtraSchedules,
  toCampaignExtraSections,
  toExtraApplicationFields,
  validateBaseHeadcount,
  validateCampaignExtraSchedules,
  validateCampaignExtraSections,
  validateExtraApplicationFields,
  validatePaidArticleFee,
  validatePaidArticleKind,
  validateRequiredHashtags,
  validateRequiredKeywords,
  validateStoreUrl,
  validateVisitWindow,
} from '@/lib/domain';
import type { LocalizedBody, LocalizedText } from '@/lib/i18n/config';
import { bodyColumn, optionalText, requiredText } from '@/lib/i18n/localized-columns';
import { kstToday } from '@/lib/kst';
import { prisma } from '@/lib/prisma';

import { revalidateAdminArea } from './revalidate';

// Shared input shape for create + update. Text + rich-text body fields are
// authored per locale (ko required; en/vi optional, empty → falls back to ko).
// Date fields are YYYY-MM-DD strings from the form's date inputs.
export interface CampaignFormInput {
  title: LocalizedText;
  intro: LocalizedText;
  businessName: LocalizedText;
  campaignType: CampaignType;
  city: City;
  theme: Theme;
  // 기자단 종류 — campaignType === 'paid_article' 일 때만 값이 온다. 폼이 다른
  // 타입에서는 셀렉트를 감추고 null로 보낸다.
  paidArticleKind?: PaidArticleKind | null;

  isAlwaysOpen: boolean;
  applicationStartAt?: string;
  applicationEndAt?: string;
  announceAt?: string;

  // 이용 가능 기간 · 이용 불가 날짜 — 신청자가 `Application.visitDate`로 고를 수
  // 있는 구간. **isAlwaysOpen과 무관하다**(상시모집이면서 특정 기간만 이용 가능한
  // 캠페인이 정상). 비어 있으면 제약 없음.
  visitPeriodStartAt?: string;
  visitPeriodEndAt?: string;
  visitBlockedDates?: string[];

  thumbnailUrl?: string;
  // 상세 페이지 세로 이미지 — 배열 순서가 곧 노출 순서(관리자 폼에서 DnD로 정렬).
  detailImageUrls?: string[];

  totalSpots: number;
  // 기준인원(신청 한 건당 인원 상한) · 자사몰 링크(초과 인원 예약처). 인원을 받는
  // 유형에서만 값이 오고 필수다 — 폼이 기자단에서는 입력을 감추고 null로 보낸다.
  baseHeadcount?: number | null;
  storeUrl?: string | null;
  collectsApplicantTime: boolean;
  requiredSocials: SocialPlatform[];

  // 필수 삽입 키워드·해시태그(# 없이). 폼이 태그 입력으로 받고 서버가 다시 정규화한다.
  // 키워드는 띄어쓰기를 보존하고(검색어 구문), 해시태그는 공백으로도 쪼갠다.
  requiredKeywords: string[];
  requiredHashtags: string[];

  // 섹션 리치텍스트 위에 얹히는 요약값. 원고료 금액은 기자단 캠페인에서만 오고
  // 필수다(폼이 다른 타입에서는 입력을 감추고 null로 보낸다).
  paidArticleFee?: number | null;
  contentGuideSummary: LocalizedText;

  // 지도 표시 토글(테마 무관). 끄면 mapQuery는 저장하지 않는다 — 폼이 빈 값으로 보낸다.
  showMap: boolean;
  // 원시 Google Place ID(접두어 없이).
  mapQuery?: string;

  // 예약 담당자 — 참여 확정 건 [검수 완료] 시 Lark 예약 요청 카드가 멘션할 사람
  // (어드민 「예약 담당자」 메뉴의 id). null = 미지정. reservationOptOut이면 「예약 요청
  // 안 함」이고 담당자는 null이다. 체험단·PRO에서만 값이 있고 다른 유형은 폼이 비워 보낸다.
  // 관리자 전용 값이라 입점사가 만든 캠페인에는 저장하지 않는다.
  reservationManagerId?: string | null;
  reservationOptOut?: boolean;
  // 예약 현황 시트 「카테고리」. 예약 담당자와 같은 규칙(체험단·PRO만, 새 캠페인은 필수).
  reservationSheetCategory?: ReservationSheetCategory | null;

  // 관리자가 자유롭게 정의하는 추가 필드. **표시 전용** — 시스템이 판단·검증·알림톡
  // 치환·검색·필터에 쓰는 값은 절대 여기 담지 않는다(정규 컬럼으로 뽑는다).
  // 배열 순서 = 노출 순서(detailImageUrls와 같은 규약). 폼이 DnD로 정렬하되
  // **추가 필드끼리만** 순서를 바꾼다 — 필수 항목 자리는 코드가 고정한다.
  extraSchedules?: CampaignExtraScheduleInput[]; // 상세 사이드바 stat 하단
  extraSections?: CampaignExtraSectionInput[]; // 상세 본문 섹션 하단

  // 신청 폼 커스텀 정의 — 위 둘과 달리 **표시 전용이 아니다**(신청자에게 질문을 던져
  // 답을 받는다). 각 필드의 id는 폼이 보낸 값을 그대로 저장한다 — 답변이 그 id로 붙어
  // 있어서 새로 발급하면 기존 답변과의 연결이 끊긴다.
  extraApplicationFields?: ExtraApplicationFieldInput[];
  extraConfirmationFields?: ExtraApplicationFieldInput[];

  requirementsBody: LocalizedBody;
  benefitsBody: LocalizedBody;
  contentGuideBody: LocalizedBody;
  linksBody: LocalizedBody;
  noticeBody: LocalizedBody;
  visitReservationBody: LocalizedBody; // 방문 및 예약 안내 — theme=food·massage·shopping only
}

export type CreateCampaignInput = CampaignFormInput;
export type UpdateCampaignInput = CampaignFormInput & { id: string };

export type CreateCampaignResult =
  // `warning`은 **저장에 성공했지만 관리자가 알아야 하는 것**이다. 실패가 아니므로
  // ok:false로 되돌리지 않는다 — 이용 가능 기간을 좁히면 이미 받아 둔 신청건이
  // 밖으로 밀려나는데, 그 조정은 「이용 불가 안내」·「이용일 변경」이 담당한다.
  { ok: true; campaignId: string; warning?: string } | { ok: false; error: string };
export type UpdateCampaignResult = CreateCampaignResult;

// Shared form-shape validation. Returns an error message or null if everything
// checks out. Past-date rule applies only to non-always-open campaigns and is
// scoped to applicationEndAt — the end date is the live "is this still open?"
// indicator on cards and detail.
function validateForm(
  input: CampaignFormInput,
  opts: { allowPastDeadline: boolean },
): string | null {
  if (!input.title.ko.trim() || !input.intro.ko.trim() || !input.businessName.ko.trim()) {
    return '필수 정보(한국어)가 누락되었습니다.';
  }
  // NaN은 어떤 비교에도 false라 `< 1`만으로는 통과한다 — 정수인지부터 본다.
  if (!Number.isInteger(input.totalSpots) || input.totalSpots < 1) {
    return '모집 인원은 1명 이상이어야 합니다.';
  }
  if (!input.requiredSocials || input.requiredSocials.length === 0) {
    return '필수 소셜 채널을 최소 1개 선택해주세요.';
  }
  // 유형 제한 테마 정합성 — 쇼핑은 체험단·기자단 전용. 폼이 1차로 막지만 서버가 최종.
  if (!isThemeAllowedForCampaignType(input.campaignType, input.theme)) {
    return '선택한 캠페인 유형에서는 사용할 수 없는 테마입니다.';
  }
  // 기자단 종류 정합성 — 기자단이면 필수, 다른 타입이면 있어선 안 된다. 이 값이
  // 리턴 제출 시 요구하는 서류를 정하므로 비어 있으면 나중에 판정이 불가능하다.
  const kindError = validatePaidArticleKind(input.campaignType, input.paidArticleKind ?? null);
  if (kindError) return kindError;
  // 기자단은 업장을 방문하지 않으므로 이용 시간을 받지 않는다. 폼이 체크박스를
  // 감추지만 서버가 1차 방어선이다 — 통과시키면 신청 폼이 기자단 건에
  // "방문 시간을 입력해주세요"를 묻는다(2026-08-13 결정).
  if (isPaidArticle(input.campaignType) && input.collectsApplicantTime) {
    return '기자단 캠페인은 이용 시간을 수집하지 않습니다.';
  }
  // 원고료 금액도 같은 규약 — 기자단이면 필수, 이벤트면 있어선 안 된다.
  // 선정 알림톡이 `원고료 : #{원고료금액}원` 형태라 빈 값이면 문구가 깨진다.
  // 체험단·PRO는 선택이고 값이 있으면 「원고료 지급」 캠페인이다(paysManuscriptFee).
  const feeError = validatePaidArticleFee(input.campaignType, input.paidArticleFee ?? null);
  if (feeError) return feeError;
  // 기준인원·자사몰 링크도 같은 규약이되 게이트가 다르다 — "기자단인가"가 아니라
  // "인원을 받는가"(collectsHeadcount)다. 신청 폼의 인원 셀렉트 범위와 「추가인원
  // 예약하기」 버튼이 이 두 값에 달려 있어 비면 폼이 제 구실을 못한다.
  const baseHeadcountError = validateBaseHeadcount(input.campaignType, input.baseHeadcount ?? null);
  if (baseHeadcountError) return baseHeadcountError;
  const storeUrlError = validateStoreUrl(input.campaignType, input.storeUrl ?? null);
  if (storeUrlError) return storeUrlError;
  // 추가 필드 — 빈 행(추가만 하고 안 채운 것)은 버리고 나머지를 검사한다.
  // 일부만 채워진 행은 여기서 에러가 되어야 한다: 조용히 버리면 관리자 입장에선
  // 입력한 값이 저장 후 사라진 것처럼 보인다.
  const extraScheduleError = validateCampaignExtraSchedules(extraScheduleRows(input));
  if (extraScheduleError) return extraScheduleError;
  const extraSectionError = validateCampaignExtraSections(extraSectionRows(input));
  if (extraSectionError) return extraSectionError;
  const extraApplicationError = validateExtraApplicationFields(extraApplicationRows(input));
  if (extraApplicationError) return extraApplicationError;
  const extraConfirmationError = validateExtraApplicationFields(extraConfirmationRows(input), {
    noun: CONFIRMATION_FIELD_NOUN,
    max: EXTRA_CONFIRMATION_FIELD_MAX,
  });
  if (extraConfirmationError) return extraConfirmationError;
  // 키워드는 정규화한 결과로 센다 — 폼이 이미 정규화하지만 서버가 1차 방어선이다.
  const keywordError = validateRequiredKeywords(normalizeKeywords(input.requiredKeywords ?? []));
  if (keywordError) return keywordError;
  const hashtagError = validateRequiredHashtags(normalizeHashtags(input.requiredHashtags ?? []));
  if (hashtagError) return hashtagError;
  // 한 줄 요약은 섹션 제목 아래 한 줄로 읽히는 값이자 알림톡 치환 변수다 —
  // 문단이 들어오면 양쪽 다 깨지므로 로케일 전부에 상한을 건다.
  if (
    (['ko', 'en', 'vi'] as const).some(
      (l) => (input.contentGuideSummary[l]?.trim().length ?? 0) > CONTENT_GUIDE_SUMMARY_MAX_LENGTH,
    )
  ) {
    return `콘텐츠 가이드 한 줄 요약은 ${CONTENT_GUIDE_SUMMARY_MAX_LENGTH}자 이내로 입력해주세요.`;
  }
  if (!input.isAlwaysOpen) {
    const required = [input.applicationStartAt, input.applicationEndAt, input.announceAt];
    if (required.some((d) => !d)) {
      return '상시모집이 아닌 캠페인은 신청기간·발표일을 입력해주세요.';
    }
    // 날짜는 YYYY-MM-DD 문자열이라 형식을 먼저 확인하고 문자열로 비교한다. 형식이 틀린
    // 값은 new Date()가 다른 날로 바꿔 저장한다(visit-window.ts isValidDateOnly).
    if (
      !isValidDateOnly(input.applicationStartAt!) ||
      !isValidDateOnly(input.applicationEndAt!) ||
      !isValidDateOnly(input.announceAt!)
    ) {
      return '신청기간·발표일의 날짜 형식이 올바르지 않습니다.';
    }
    if (input.applicationStartAt! > input.applicationEndAt!) {
      return '신청 시작일이 종료일보다 늦을 수 없습니다.';
    }
    // 「오늘」은 KST 달력 날짜다. 서버(컨테이너)는 UTC라 setHours(0)로 자르면 KST 00~09시에
    // 어제 날짜가 종료일로 통과하고, 저장 즉시 마감(isCampaignClosed) 상태가 된다.
    if (!opts.allowPastDeadline && input.applicationEndAt! < kstToday()) {
      return '신청 종료일은 오늘 이후여야 합니다.';
    }
  }
  // 이용 가능 기간은 **isAlwaysOpen 밖**에서 본다 — 상시모집이면서 특정 기간만
  // 이용 가능한 캠페인이 정상적인 조합이라 위 블록에 넣을 수 없다.
  const visitWindowError = validateVisitWindow(toVisitWindow(input));
  if (visitWindowError) return visitWindowError;
  // 상세 이미지 장수 상한 — 폼이 1차로 막지만 서버 액션은 외부에서도 호출될 수 있다.
  if (toDetailImageUrls(input).length > CAMPAIGN_DETAIL_IMAGE_MAX) {
    return `상세페이지 이미지는 최대 ${CAMPAIGN_DETAIL_IMAGE_MAX}장까지 등록할 수 있습니다.`;
  }
  if (
    input.reservationSheetCategory &&
    !RESERVATION_SHEET_CATEGORIES.includes(input.reservationSheetCategory)
  ) {
    return '시트 카테고리를 다시 선택해주세요.';
  }
  // 지도 검색어/place_id 길이 상한 (렌더는 호스트 하드코딩 + URL-encode라 인젝션
  // 벡터는 없고, 비정상 길이 입력만 차단).
  if (input.mapQuery && input.mapQuery.trim().length > 300) {
    return '지도 위치(검색어 또는 place_id)가 너무 깁니다.';
  }
  return null;
}

// 상세 이미지 URL 정규화 — 빈 문자열은 버리고 순서는 폼이 보낸 그대로 유지한다
// (배열 순서 = 상세 페이지 노출 순서).
// 빈 행을 걸러 낸 추가 필드. `?? []`는 서버 액션이 폼 외부에서도 호출될 수 있어서다
// (input.requiredKeywords ?? [] 와 같은 방어).
const extraScheduleRows = (input: CampaignFormInput) =>
  (input.extraSchedules ?? []).filter((r) => !isCampaignExtraScheduleBlank(r));
const extraSectionRows = (input: CampaignFormInput) =>
  (input.extraSections ?? []).filter((r) => !isCampaignExtraSectionBlank(r));
const extraApplicationRows = (input: CampaignFormInput) =>
  (input.extraApplicationFields ?? []).filter((r) => !isExtraApplicationFieldBlank(r));

const extraConfirmationRows = (input: CampaignFormInput) =>
  (input.extraConfirmationFields ?? []).filter((r) => !isExtraApplicationFieldBlank(r));

// 추가 필드 JSON 컬럼. 순서는 폼이 보낸 그대로 유지한다(배열 순서 = 노출 순서).
// 컬럼이 NOT NULL DEFAULT '[]' 이므로 Prisma.JsonNull은 쓰지 않는다 — bodyColumn이
// 빈 본문을 JsonNull로 접는 것과 다른 규약이다(빈 상태의 표현이 [] 하나뿐이라
// null과 []가 같은 뜻이 되는 모호함이 없다).
function toExtraFieldColumns(input: CampaignFormInput) {
  return {
    extraSchedules: toCampaignExtraSchedules(
      extraScheduleRows(input),
    ) as unknown as Prisma.InputJsonValue,
    extraSections: toCampaignExtraSections(
      extraSectionRows(input),
    ) as unknown as Prisma.InputJsonValue,
    extraApplicationFields: toExtraApplicationFields(
      extraApplicationRows(input),
    ) as unknown as Prisma.InputJsonValue,
    extraConfirmationFields: toExtraApplicationFields(
      extraConfirmationRows(input),
    ) as unknown as Prisma.InputJsonValue,
  };
}

function toDetailImageUrls(input: CampaignFormInput): string[] {
  return (input.detailImageUrls ?? []).map((url) => url.trim()).filter(Boolean);
}

// Maps form input to the column subset shared by create + update. Always-open
// campaigns null out the date columns so the detail view's "콘텐츠 가이드
// 본문 참고" fallback kicks in cleanly.
//
// contentStartAt/contentEndAt은 **항상 null로 쓴다.** 컬럼은 남겨 두되 더 이상 입력을
// 받지 않는다 — 리턴 마감이 캠페인이 아니라 지원 건의 진행에서 나오게 바뀌면서
// (contentDueAtFor) 이 기간은 실제 마감과 어긋나기만 하는 값이 됐다.
function toDateColumns(input: CampaignFormInput) {
  if (input.isAlwaysOpen) {
    return {
      isAlwaysOpen: true,
      applicationStartAt: null,
      applicationEndAt: null,
      announceAt: null,
      contentStartAt: null,
      contentEndAt: null,
    };
  }
  return {
    isAlwaysOpen: false,
    applicationStartAt: new Date(input.applicationStartAt!),
    applicationEndAt: new Date(input.applicationEndAt!),
    announceAt: new Date(input.announceAt!),
    contentStartAt: null,
    contentEndAt: null,
  };
}

// 폼 입력 → VisitWindow. 검증과 컬럼 매핑이 같은 값을 보게 한 관문 하나.
function toVisitWindow(input: CampaignFormInput): VisitWindow {
  return normalizeVisitWindow({
    startAt: input.visitPeriodStartAt || undefined,
    endAt: input.visitPeriodEndAt || undefined,
    blockedDates: input.visitBlockedDates ?? [],
  });
}

// 이용 가능 기간 컬럼. toDateColumns와 나눠 둔 이유는 **isAlwaysOpen 게이트를
// 공유하지 않기 때문**이다 — 상시모집 캠페인도 이용 기간을 가질 수 있다.
function toVisitWindowColumns(input: CampaignFormInput) {
  const w = toVisitWindow(input);
  return {
    visitPeriodStartAt: w.startAt ? new Date(w.startAt) : null,
    visitPeriodEndAt: w.endAt ? new Date(w.endAt) : null,
    // 기간이 없으면 불가일도 의미가 없다(validateVisitWindow가 그 조합을 이미
    // 거절하지만, 저장 형태에 모순이 남지 않게 여기서도 못박는다).
    visitBlockedDates: w.startAt ? w.blockedDates : [],
  };
}

// Localized text + rich-text body columns (per-locale). ko required; en/vi
// stored as null when empty so reads fall back to ko.
function toLocalizedColumns(input: CampaignFormInput) {
  return {
    titleKo: requiredText(input.title.ko),
    titleEn: optionalText(input.title.en),
    titleVi: optionalText(input.title.vi),
    introKo: requiredText(input.intro.ko),
    introEn: optionalText(input.intro.en),
    introVi: optionalText(input.intro.vi),
    businessNameKo: requiredText(input.businessName.ko),
    businessNameEn: optionalText(input.businessName.en),
    businessNameVi: optionalText(input.businessName.vi),

    requirementsBodyKo: bodyColumn(input.requirementsBody.ko),
    requirementsBodyEn: bodyColumn(input.requirementsBody.en),
    requirementsBodyVi: bodyColumn(input.requirementsBody.vi),
    benefitsBodyKo: bodyColumn(input.benefitsBody.ko),
    benefitsBodyEn: bodyColumn(input.benefitsBody.en),
    benefitsBodyVi: bodyColumn(input.benefitsBody.vi),
    contentGuideBodyKo: bodyColumn(input.contentGuideBody.ko),
    contentGuideBodyEn: bodyColumn(input.contentGuideBody.en),
    contentGuideBodyVi: bodyColumn(input.contentGuideBody.vi),
    // ko도 optionalText — 한 줄 요약은 필수가 아니다(비면 섹션에 요약 줄이 없다).
    contentGuideSummaryKo: optionalText(input.contentGuideSummary.ko),
    contentGuideSummaryEn: optionalText(input.contentGuideSummary.en),
    contentGuideSummaryVi: optionalText(input.contentGuideSummary.vi),
    linksBodyKo: bodyColumn(input.linksBody.ko),
    linksBodyEn: bodyColumn(input.linksBody.en),
    linksBodyVi: bodyColumn(input.linksBody.vi),
    noticeBodyKo: bodyColumn(input.noticeBody.ko),
    noticeBodyEn: bodyColumn(input.noticeBody.en),
    noticeBodyVi: bodyColumn(input.noticeBody.vi),
    visitReservationBodyKo: bodyColumn(input.visitReservationBody.ko),
    visitReservationBodyEn: bodyColumn(input.visitReservationBody.en),
    visitReservationBodyVi: bodyColumn(input.visitReservationBody.vi),
  };
}

// 예약 담당자 컬럼 값. 예약 요청 대상 유형(체험단·PRO)이 아니면 무조건 비운다 —
// paidArticleKind와 같은 규약으로 유형을 바꾼 수정 건에 옛 값이 남지 않게 한다.
// 「예약 요청 안 함」이면 담당자는 비운다(둘은 함께 서지 않는다).
function toReservationManagerColumns(input: CampaignFormInput): {
  reservationManagerId: string | null;
  reservationOptOut: boolean;
} {
  if (!isReservationCampaignType(input.campaignType)) {
    return { reservationManagerId: null, reservationOptOut: false };
  }
  const optOut = Boolean(input.reservationOptOut);
  return {
    reservationManagerId: optOut ? null : (input.reservationManagerId ?? null),
    reservationOptOut: optOut,
  };
}

// 고른 담당자가 목록에 있고 사용 중인지 확인한다. 서버 액션은 폼 밖에서도 불릴 수 있다.
// 수정 화면에서 이미 지정돼 있던 사람은 사용 안 함이 됐어도 그대로 둘 수 있다.
async function validateReservationManager(
  input: CampaignFormInput,
  currentManagerId: string | null,
): Promise<string | null> {
  const { reservationManagerId } = toReservationManagerColumns(input);
  if (!reservationManagerId || reservationManagerId === currentManagerId) return null;
  const manager = await prisma.reservationManager.findUnique({
    where: { id: reservationManagerId },
    select: { active: true },
  });
  return manager?.active ? null : '예약 담당자를 다시 선택해주세요.';
}

function toReservationSheetCategoryColumn(
  input: CampaignFormInput,
): ReservationSheetCategory | null {
  return isReservationCampaignType(input.campaignType)
    ? (input.reservationSheetCategory ?? null)
    : null;
}

export async function createCampaignAction(
  input: CreateCampaignInput,
): Promise<CreateCampaignResult> {
  const profile = await requireAdminOrBrand();

  const error = validateForm(input, { allowPastDeadline: false });
  if (error) return { ok: false, error };

  // 새 체험단·PRO 캠페인은 등록할 때 예약 담당자를 고른다(요청서: "새로 만드는 캠페인은
  // 등록할 때 운영자가 고릅니다"). 입점사 등록은 운영팀 값이라 받지 않는다 — 승인 뒤
  // 관리자가 수정 화면에서 지정한다. 기존 캠페인 수정은 미지정으로 둘 수 있다
  // (투어&티켓·쇼핑은 운영팀이 나중에 한 번 지정한다).
  if (
    profile.role === 'admin' &&
    isReservationCampaignType(input.campaignType) &&
    !input.reservationManagerId &&
    !input.reservationOptOut
  ) {
    return { ok: false, error: '예약 담당자를 선택해주세요.' };
  }
  if (profile.role === 'admin') {
    const managerError = await validateReservationManager(input, null);
    if (managerError) return { ok: false, error: managerError };
  }
  // 시트 카테고리도 같은 규칙이다(2026-11-20 운영팀 결정 — 캠페인 생성 시 별도 선택).
  if (
    profile.role === 'admin' &&
    isReservationCampaignType(input.campaignType) &&
    !input.reservationSheetCategory
  ) {
    return { ok: false, error: '시트 카테고리를 선택해주세요.' };
  }

  // Initial status depends on who's creating:
  //   admin → 'active' (no approval needed)
  //   brand → 'pending_review' (admin must approve before public listing)
  // Either way the campaign is born hidden (isVisible=false); the owner flips
  // visibility on from the dashboard once it's ready to go public.
  const isBrand = profile.role === 'brand';

  if (isBrand) {
    const brand = await prisma.brand.findUnique({
      where: { id: profile.id },
      select: { verified: true },
    });
    if (!brand) {
      return { ok: false, error: '브랜드 프로필 등록이 먼저 필요합니다.' };
    }
    if (!brand.verified) {
      return { ok: false, error: '사업자 인증 완료 후 캠페인을 등록할 수 있습니다.' };
    }
  }

  const created = await prisma.campaign.create({
    data: {
      ...toLocalizedColumns(input),
      campaignType: input.campaignType,
      city: input.city,
      theme: input.theme,
      // 타입을 기자단에서 다른 값으로 바꾼 수정 건은 여기서 null로 덮여야 한다 —
      // 남겨두면 체험단 캠페인에 기자단 종류가 붙은 채로 남는다.
      paidArticleKind: input.paidArticleKind ?? null,
      paidArticleFee: input.paidArticleFee ?? null,
      requiredKeywords: normalizeKeywords(input.requiredKeywords ?? []),
      requiredHashtags: normalizeHashtags(input.requiredHashtags ?? []),
      ...toDateColumns(input),
      ...toVisitWindowColumns(input),
      thumbnailUrl: input.thumbnailUrl?.trim() || null,
      detailImageUrls: toDetailImageUrls(input),
      totalSpots: input.totalSpots,
      spotsAvailable: input.totalSpots,
      // paidArticleKind와 같은 규약 — 유형을 바꾼 수정 건에서 값이 남지 않도록
      // 폼이 보낸 대로 항상 덮어쓴다(기자단이면 폼이 null을 보낸다).
      baseHeadcount: input.baseHeadcount ?? null,
      storeUrl: input.storeUrl?.trim() || null,
      collectsApplicantTime: input.collectsApplicantTime,
      requiredSocials: input.requiredSocials,
      showMap: input.showMap,
      mapQuery: input.mapQuery?.trim() || null,
      // 운영팀 값이라 입점사 등록에서는 받지 않는다(위 주석).
      ...(isBrand
        ? { reservationManagerId: null, reservationOptOut: false }
        : toReservationManagerColumns(input)),
      reservationSheetCategory: isBrand ? null : toReservationSheetCategoryColumn(input),
      ...toExtraFieldColumns(input),
      status: isBrand ? 'pending_review' : 'active',
      isVisible: false,
      brandId: isBrand ? profile.id : null,
    },
  });

  updateTag('campaigns'); // Data Cache: getPublicCampaigns + carousels (tagged 'campaigns')
  revalidatePath('/');
  await revalidateAdminArea();
  if (isBrand) revalidatePath('/brand');

  return { ok: true, campaignId: created.id };
}

// Admin edits an existing campaign. totalSpots changes propagate to
// spotsAvailable by the same delta so the gap (filled = total - available)
// stays correct relative to existing applications. Status isn't touched
// here — brand-side resubmission goes through a separate path.
export async function updateCampaignAction(
  input: UpdateCampaignInput,
): Promise<UpdateCampaignResult> {
  await requireAdmin();

  // Edits can keep a past application end date (e.g. correcting copy after a
  // campaign already closed); the public-side filter handles status visibility.
  const error = validateForm(input, { allowPastDeadline: true });
  if (error) return { ok: false, error };

  const existing = await prisma.campaign.findUnique({
    where: { id: input.id },
    select: { totalSpots: true, spotsAvailable: true, reservationManagerId: true },
  });
  if (!existing) return { ok: false, error: '캠페인을 찾을 수 없습니다.' };
  const managerError = await validateReservationManager(input, existing.reservationManagerId);
  if (managerError) return { ok: false, error: managerError };

  // Preserve the count of already-filled spots: filled = old.total - old.available.
  // New available = max(0, new.total - filled) so the admin can shrink the
  // campaign even if it goes below the current applicant count (front-end
  // can warn separately).
  const filled = existing.totalSpots - existing.spotsAvailable;
  const nextAvailable = Math.max(0, input.totalSpots - filled);

  await prisma.campaign.update({
    where: { id: input.id },
    data: {
      ...toLocalizedColumns(input),
      campaignType: input.campaignType,
      city: input.city,
      theme: input.theme,
      // 타입을 기자단에서 다른 값으로 바꾼 수정 건은 여기서 null로 덮여야 한다 —
      // 남겨두면 체험단 캠페인에 기자단 종류가 붙은 채로 남는다.
      paidArticleKind: input.paidArticleKind ?? null,
      paidArticleFee: input.paidArticleFee ?? null,
      requiredKeywords: normalizeKeywords(input.requiredKeywords ?? []),
      requiredHashtags: normalizeHashtags(input.requiredHashtags ?? []),
      ...toDateColumns(input),
      ...toVisitWindowColumns(input),
      thumbnailUrl: input.thumbnailUrl?.trim() || null,
      detailImageUrls: toDetailImageUrls(input),
      totalSpots: input.totalSpots,
      spotsAvailable: nextAvailable,
      // 생성과 같은 규약 — 기자단으로 바꾼 건에서 옛 기준인원·자사몰 링크가 남지
      // 않도록 항상 덮어쓴다.
      baseHeadcount: input.baseHeadcount ?? null,
      storeUrl: input.storeUrl?.trim() || null,
      collectsApplicantTime: input.collectsApplicantTime,
      requiredSocials: input.requiredSocials,
      showMap: input.showMap,
      mapQuery: input.mapQuery?.trim() || null,
      ...toReservationManagerColumns(input),
      reservationSheetCategory: toReservationSheetCategoryColumn(input),
      ...toExtraFieldColumns(input),
    },
  });

  updateTag('campaigns'); // Data Cache: getPublicCampaigns + carousels (tagged 'campaigns')
  revalidatePath('/');
  await revalidateAdminArea();
  revalidatePath(`/campaigns/${input.id}`);
  return {
    ok: true,
    campaignId: input.id,
    warning: await visitWindowConflictWarning(input.id, input),
  };
}

// 이용 가능 기간을 좁히거나 불가일을 늘리면 이미 받아 둔 신청건의 이용일이 창 밖으로
// 밀려날 수 있다. **저장을 막지 않는다** — 업체 사정으로 정말 못 받게 된 날짜를
// 등록할 수 없게 되면 그게 더 나쁘고, 조정은 「이용 불가 안내」·「이용일 변경」이
// 담당한다. 대신 관리자가 모르고 지나가지 않도록 건수를 돌려준다.
//
// 진행 중인 건만 센다 — 취소·미선정·완료 건의 지난 이용일은 고칠 것이 없다.
async function visitWindowConflictWarning(
  campaignId: string,
  input: CampaignFormInput,
): Promise<string | undefined> {
  const w = toVisitWindow(input);
  if (!isVisitWindowRestricted(w)) return undefined;

  const live = await prisma.application.findMany({
    where: {
      campaignId,
      status: { in: ['pending', ...IN_PROGRESS_STATUSES] },
    },
    select: { visitDate: true },
  });
  const conflicts = live.filter((a) =>
    isVisitDateOutsideWindow(a.visitDate.toISOString().slice(0, 10), w),
  ).length;
  if (conflicts === 0) return undefined;

  const { visitDateShortLabel } = applicationFieldConfig(input.campaignType);
  return `이미 접수된 신청 ${conflicts}건의 ${visitDateShortLabel}이 새 이용 가능 기간을 벗어납니다. 저장은 되었으며, 해당 건은 「이용 불가 안내」 또는 「이용일 변경」으로 조정해주세요.`;
}

export type ReviewResult = { ok: true } | { ok: false; error: string };

// Owner toggles a campaign's public visibility (isVisible). Admins can toggle
// any campaign; brands only their own (canManageCampaign). Visibility is a
// separate axis from status — the public filter still requires the campaign to
// be active/closed, so this can't be used to bypass approval. We only allow
// toggling on already-approved (active/closed) campaigns; pending_review /
// rejected have nothing to publish yet.
export async function toggleCampaignVisibilityAction(
  campaignId: string,
  isVisible: boolean,
): Promise<ReviewResult> {
  const profile = await requireAdminOrBrand();

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { brandId: true, status: true, deletedAt: true },
  });
  if (!campaign || campaign.deletedAt) {
    return { ok: false, error: '캠페인을 찾을 수 없습니다.' };
  }
  if (!canManageCampaign(profile, campaign)) {
    return { ok: false, error: '이 캠페인을 변경할 권한이 없습니다.' };
  }
  if (campaign.status !== 'active' && campaign.status !== 'closed') {
    return { ok: false, error: '승인 완료된 캠페인만 노출 여부를 변경할 수 있습니다.' };
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { isVisible },
  });

  updateTag('campaigns'); // Data Cache: getPublicCampaigns + carousels (tagged 'campaigns')
  revalidatePath('/');
  await revalidateAdminArea();
  revalidatePath('/brand');
  revalidatePath(`/campaigns/${campaignId}`);
  return { ok: true };
}

// 관리자 수동 마감 / 모집 재개 — active ⇄ closed.
//
// **신청 종료일 경과는 여기로 오지 않는다.** 그건 DB를 건드리지 않는 파생 판정이고
// (isCampaignClosed), 화면과 신청 액션이 kstToday()로 함께 본다. 이 액션은 "날짜는
// 아직 남았는데 그만 받겠다"(또는 그 반대)는 사람의 결정만 기록한다.
//
// 재개가 파생 마감을 이기지 못한다는 점이 중요하다: 종료일이 이미 지난 캠페인은
// closed → active로 돌려놔도 목록에서 계속 마감으로 보인다. 그래서 폼이 그 사실을
// 안내하고 종료일도 함께 고치도록 유도한다.
async function setCampaignStatus(
  campaignId: string,
  from: 'active' | 'closed',
  to: 'active' | 'closed',
  wrongStateError: string,
): Promise<ReviewResult> {
  await requireAdmin();

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { status: true, deletedAt: true },
  });
  if (!campaign || campaign.deletedAt) {
    return { ok: false, error: '캠페인을 찾을 수 없습니다.' };
  }
  // 스테일 UI 클릭이 라이프사이클을 덮어쓰지 못하게 — approve/reject와 같은 방어.
  if (campaign.status !== from) return { ok: false, error: wrongStateError };

  await prisma.campaign.update({ where: { id: campaignId }, data: { status: to } });

  updateTag('campaigns'); // Data Cache: getPublicCampaigns + carousels (tagged 'campaigns')
  revalidatePath('/');
  await revalidateAdminArea();
  revalidatePath('/brand');
  revalidatePath(`/campaigns/${campaignId}`);
  return { ok: true };
}

export async function closeCampaignAction(campaignId: string): Promise<ReviewResult> {
  return setCampaignStatus(
    campaignId,
    'active',
    'closed',
    '모집 중인 캠페인만 마감할 수 있습니다.',
  );
}

export async function reopenCampaignAction(campaignId: string): Promise<ReviewResult> {
  return setCampaignStatus(
    campaignId,
    'closed',
    'active',
    '마감된 캠페인만 모집을 재개할 수 있습니다.',
  );
}

// Admin approves a brand-submitted campaign — moves pending_review → active.
// Anything in another state is rejected here so a stale UI click can't
// override the lifecycle.
export async function approveCampaignAction(campaignId: string): Promise<ReviewResult> {
  await requireAdmin();

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { status: true },
  });
  if (!campaign) return { ok: false, error: '캠페인을 찾을 수 없습니다.' };
  if (campaign.status !== 'pending_review') {
    return { ok: false, error: '승인 대기 상태의 캠페인만 승인할 수 있습니다.' };
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { status: 'active' },
  });

  updateTag('campaigns'); // Data Cache: getPublicCampaigns + carousels (tagged 'campaigns')
  revalidatePath('/');
  await revalidateAdminArea();
  revalidatePath('/brand');
  return { ok: true };
}

// Admin rejects a brand-submitted campaign. Brands can revise and resubmit;
// for now we don't store the reason — Phase 4-ish: add a campaign_reviews
// table to capture admin feedback.
export async function rejectCampaignAction(campaignId: string): Promise<ReviewResult> {
  await requireAdmin();

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { status: true },
  });
  if (!campaign) return { ok: false, error: '캠페인을 찾을 수 없습니다.' };
  if (campaign.status !== 'pending_review') {
    return { ok: false, error: '승인 대기 상태의 캠페인만 거절할 수 있습니다.' };
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { status: 'rejected' },
  });

  await revalidateAdminArea();
  revalidatePath('/brand');
  return { ok: true };
}

// Admin soft-deletes a campaign. The row and its applications/return content
// are retained (set deletedAt); every read query filters on deletedAt: null so
// it disappears from public, brand, admin, and carousel surfaces. Idempotent —
// an already-deleted campaign returns an error rather than re-stamping.
// 서버 액션은 클라이언트가 보낸 값을 그대로 받으므로, uuid가 아닌 문자열이
// Prisma로 흘러가 캐스트 에러가 나지 않도록 형식부터 확인한다.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function deleteCampaignAction(campaignId: string): Promise<ReviewResult> {
  await requireAdmin();

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { deletedAt: true },
  });
  if (!campaign || campaign.deletedAt) {
    return { ok: false, error: '캠페인을 찾을 수 없습니다.' };
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { deletedAt: new Date() },
  });

  updateTag('campaigns'); // Data Cache: getPublicCampaigns + carousels (tagged 'campaigns')
  revalidatePath('/');
  await revalidateAdminArea();
  revalidatePath('/brand');
  return { ok: true };
}

export type BulkDeleteResult = { ok: true; deleted: number } | { ok: false; error: string };

// 목록에서 체크한 캠페인을 한 번에 소프트 삭제한다. 단건 삭제와 동작은 같고
// (deletedAt만 채움 → /admin/campaigns/deleted에서 복원 가능), 캠페인마다 왕복하지
// 않도록 updateMany 한 번으로 처리한다.
export async function deleteCampaignsAction(campaignIds: string[]): Promise<BulkDeleteResult> {
  await requireAdmin();

  // 잘못된 형식의 id가 섞이면 Postgres uuid 캐스트에서 통째로 터진다. 우리 화면이
  // 보내는 값이긴 하지만 서버 액션은 외부에서도 호출될 수 있으니 걸러낸다.
  const ids = [...new Set(campaignIds.filter((id) => UUID_RE.test(id)))];
  if (ids.length === 0) return { ok: false, error: '선택된 캠페인이 없습니다.' };
  // 목록 한 페이지가 최대 100건이라 그 이상은 정상 경로가 아니다.
  if (ids.length > 100) return { ok: false, error: '한 번에 100건까지만 삭제할 수 있습니다.' };

  // deletedAt: null 조건 덕에 이미 삭제된 건은 세지 않는다 — count가 실제 삭제 건수.
  const { count } = await prisma.campaign.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (count === 0) return { ok: false, error: '삭제할 캠페인을 찾을 수 없습니다.' };

  updateTag('campaigns'); // Data Cache: getPublicCampaigns + carousels (tagged 'campaigns')
  revalidatePath('/');
  await revalidateAdminArea();
  revalidatePath('/brand');
  return { ok: true, deleted: count };
}

// Admin restores a soft-deleted campaign (clears deletedAt). The campaign
// reappears on every surface with whatever status it had before deletion.
export async function restoreCampaignAction(campaignId: string): Promise<ReviewResult> {
  await requireAdmin();

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { deletedAt: true },
  });
  if (!campaign || !campaign.deletedAt) {
    return { ok: false, error: '삭제된 캠페인을 찾을 수 없습니다.' };
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { deletedAt: null },
  });

  updateTag('campaigns'); // Data Cache: getPublicCampaigns + carousels (tagged 'campaigns')
  revalidatePath('/');
  await revalidateAdminArea();
  revalidatePath('/brand');
  return { ok: true };
}
