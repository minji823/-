'use client';

import { AlertCircle, Calendar, Clock, ExternalLink, UserPen } from 'lucide-react';
import { useLocale } from 'next-intl';
import Link from 'next/link';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { Controller, useForm, useWatch, type Control } from 'react-hook-form';
import { toast } from 'sonner';

import { applyToCampaignAction } from '@/lib/actions/applications';
import {
  applicationFieldConfig,
  applicationFloorNotice,
  applicationHeadcountLimit,
  earliestApplicableDate,
  extraAnswerDrafts,
  PHONE_REQUIRED_TO_APPLY_MESSAGE,
  SELECTION_RESULT_NOTICE,
  toExtraApplicationAnswers,
  validateApplicationHeadcount,
  validateExtraApplicationAnswers,
  validateVisitDateInWindow,
  visitDateLabelNote,
  visitWindowFromDate,
  visitWindowNotice,
  type Campaign,
  type ExtraAnswerDrafts,
} from '@/lib/domain';
import { SOCIAL_PLATFORM_LABEL, type SocialPlatform } from '@/lib/domain/social';
import type { VerifiedSocialMap } from '@/lib/domain/verified-social';
import type { Locale } from '@/lib/i18n/config';
import { pickLocale } from '@/lib/i18n/pick-locale';
import {
  applicationSocialSlots,
  blockingRegisteredSlots,
  profileEditHrefForApply,
  reregisterSocialMessage,
  type ApplicationSocialSlot,
} from '@/lib/social/application-socials';

import { ExtraAnswerFields } from './ExtraAnswerFields';
import { HeadcountPicker } from './HeadcountPicker';
import { InstagramAccountStatus, useInstagramCheck } from './InstagramAccountStatus';
import { NaverBlogStatus, useNaverBlogCheck } from './NaverBlogStatus';
import { VerifiedSocialRow } from './SocialVerifiedInfo';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { DatePicker } from './ui/date-picker';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { VisitTimePicker } from './VisitTimePicker';
import { useYouTubeCheck, YouTubeChannelStatus } from './YouTubeChannelStatus';

interface ApplicationFormValues {
  blogUrl: string;
  instagramUrl: string;
  youtubeUrl: string;
  visitDate: string;
  applicantTime: string;
  numAdults: number;
  numChildren: number;
  agreePortrait: boolean;
  agreeCampaign: boolean;
  agreePrivacy: boolean;
  // Master "select all" — derived but tracked in form state so its checked
  // state is bidirectionally synced with the three required items.
  agreeAll: boolean;
}

type RequiredAgreementKey = 'agreePortrait' | 'agreeCampaign' | 'agreePrivacy';

const REQUIRED_AGREEMENTS: readonly {
  key: RequiredAgreementKey;
  label: string;
  // When set, a "자세히보기" link opens this path in a new tab.
  detailHref?: string;
}[] = [
  { key: 'agreePortrait', label: '초상권 활용 및 저작물 이용 동의' },
  {
    key: 'agreeCampaign',
    label: '캠페인 유의사항 · 취소 위약금 · 콘텐츠 제3자 제공 동의',
    detailHref: '/terms',
  },
  { key: 'agreePrivacy', label: '개인정보 제3자 제공 동의', detailHref: '/privacy' },
] as const;

export interface ApplicationFormPrefill {
  name: string;
  email: string;
  phone?: string;
  blogUrl?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  // 등록 채널의 스냅샷(블로그 소유권 인증 주입 완료). 등록 채널을 읽기 전용으로
  // 그릴 때 쓴다.
  socials?: VerifiedSocialMap;
}

interface ApplicationFormProps {
  // 이 폼이 실제로 읽는 필드만 받는다 — 어드민의 신청 폼 편집 화면이 같은 컴포넌트를
  // 재사용하는데(preview), 거기엔 저장 전 캠페인이라 완전한 Campaign이 없다.
  campaign: Pick<
    Campaign,
    | 'id'
    | 'campaignType'
    // 숙소 체험단만 이용 희망일 라벨이 달라진다(visitDateLabelNote).
    | 'theme'
    | 'collectsApplicantTime'
    | 'requiredSocials'
    // 기준인원 = 이 신청 한 건이 고를 수 있는 인원 상한. 자사몰 링크 = 그 상한을
    // 넘는 동행을 신청자가 직접 예약하는 주소(인원 칸 아래 버튼이 연다).
    | 'baseHeadcount'
    | 'storeUrl'
    | 'extraApplicationFields'
    // 이용 가능 기간 · 이용 불가 날짜 — 달력의 범위·회색 처리와 제출 검증이 같은
    // 값을 본다(§domain/visit-window).
    | 'visitWindow'
  >;
  prefill: ApplicationFormPrefill;
  onClose: () => void;
  // 어드민의 「신청정보 수정」 창 전용. 켜면 모든 입력이 잠기고 제출 버튼이 사라지며,
  // 추가 질문 자리에 편집 UI(slot)가 대신 들어간다.
  // 이 폼을 그대로 쓰는 이유: 신청자가 보는 화면을 흉내 내면 두 곳이 갈라진다.
  preview?: { extraFieldsSlot: ReactNode };
}

export function ApplicationForm({ campaign, prefill, onClose, preview }: ApplicationFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<ApplicationFormValues>({
    defaultValues: {
      // 소셜 입력칸은 미등록 필수 채널에만 뜬다 — 등록 채널은 폼 값이 아니다.
      blogUrl: '',
      instagramUrl: '',
      youtubeUrl: '',
      visitDate: '',
      applicantTime: '',
      numAdults: 1,
      numChildren: 0,
      agreePortrait: false,
      agreeCampaign: false,
      agreePrivacy: false,
      agreeAll: false,
    },
  });

  const agreements = useWatch({
    control,
    name: ['agreePortrait', 'agreeCampaign', 'agreePrivacy'],
  });
  const allChecked = agreements.every(Boolean);

  // 소셜 채널 구성 — 등록 채널은 읽기 전용, 미등록 필수 채널만 입력(서버와 같은 판정).
  const socialSlots = applicationSocialSlots(campaign.requiredSocials, {
    blog: prefill.blogUrl,
    instagram: prefill.instagramUrl,
    youtube: prefill.youtubeUrl,
  });
  const blockingSlots = blockingRegisteredSlots(socialSlots);
  const isInputSlot = (platform: SocialPlatform) =>
    socialSlots.some((s) => s.platform === platform && s.kind === 'input');
  const hasRegisteredSlot = socialSlots.some((s) => s.kind === 'registered');
  const profileEditHref = profileEditHrefForApply(campaign.id);

  const [blogUrlValue, instagramUrlValue, youtubeUrlValue] = useWatch({
    control,
    name: ['blogUrl', 'instagramUrl', 'youtubeUrl'],
  });
  const blogCheck = useNaverBlogCheck(isInputSlot('blog') ? (blogUrlValue ?? '') : '');
  const instagramCheck = useInstagramCheck(
    isInputSlot('instagram') ? (instagramUrlValue ?? '') : '',
  );
  const youtubeCheck = useYouTubeCheck(isInputSlot('youtube') ? (youtubeUrlValue ?? '') : '');

  // 연락처는 인증된 프로필 번호만 쓴다 — 칸은 보여주기만 하고, 등록·변경은 휴대폰
  // 인증을 거치는 「내 정보」에서만 한다. 번호가 없는 계정은 신청할 수 없고 그 안내를
  // 칸 자리에 띄운다(PHONE_REQUIRED_TO_APPLY_MESSAGE — 서버도 같은 규칙으로 막는다).
  const hasSavedPhone = Boolean(prefill.phone);

  // 오늘 포함 3일 뒤까지는 신청할 수 없다(earliestApplicableDate). 하한은 KST
  // 기준이라 해외에서 접속해도 서버(applyToCampaignAction)와 같은 판정이 나온다.
  // 오늘은 고를 수 없으므로 시간에는 하한이 없다.
  const earliest = earliestApplicableDate();

  // 캠페인 타입별 폼 차이(날짜 라벨·인원 수집 여부)의 단일 근거. 기자단은 업장을
  // 방문하지 않아 같은 visitDate 컬럼이 "컨텐츠 발행 가능일"로 읽히고, 인원을
  // 받지 않는다.
  const { visitDateLabel, collectsHeadcount } = applicationFieldConfig(campaign.campaignType);
  // 인원 셀렉트 범위. 신규 신청이라 상한은 항상 현재 기준인원이다(수정 창만 저장값을
  // 하한으로 끌어올린다). 서버(applyToCampaignAction)가 같은 함수로 재검증한다.
  const headcountLimit = applicationHeadcountLimit(campaign);
  const numAdults = useWatch({ control, name: 'numAdults' });
  const numChildren = useWatch({ control, name: 'numChildren' });
  // 숙소 체험단만 붙는 괄호 설명(체크인 기준). 라벨 표시에만 쓴다 — 위 변수를 늘리면
  // 검증 문구·달력 placeholder까지 따라 늘어난다.
  const visitDateNote = visitDateLabelNote(campaign.campaignType, campaign.theme);
  // 관리자가 정한 이용 가능 기간·불가일. 달력의 범위·회색 처리와 제출 검증이 같은
  // 값을 본다 — 서버(applyToCampaignAction)도 같은 함수로 재검증한다.
  const visitWindow = campaign.visitWindow;
  const visitWindowNoticeText = visitWindowNotice(visitWindow);

  // 캠페인이 정의한 추가 수집 필드의 답변. RHF가 아니라 useState인 이유는 필드가
  // 런타임에 정해져 defaultValues를 미리 짤 수 없고, 값 모양이 kind마다 다르기
  // 때문이다(CampaignForm이 로케일별 텍스트를 useState로 다루는 것과 같은 취지).
  const extraFields = campaign.extraApplicationFields;
  const locale = useLocale() as Locale;
  const [extraDrafts, setExtraDrafts] = useState<ExtraAnswerDrafts>(() =>
    extraAnswerDrafts(extraFields),
  );
  const [extraError, setExtraError] = useState<string | null>(null);

  // Keep the "전체동의" checkbox visually in sync when each individual row
  // toggles. Reflecting an effect of upstream state, not driving it.
  useEffect(() => {
    setValue('agreeAll', allChecked, { shouldDirty: false });
  }, [allChecked, setValue]);

  const onToggleAll = (checked: boolean) => {
    setValue('agreeAll', checked);
    for (const { key } of REQUIRED_AGREEMENTS) {
      setValue(key, checked, { shouldValidate: true });
    }
  };

  const onSubmit = (data: ApplicationFormValues) => {
    // 미리보기에서는 제출 버튼이 없고 fieldset도 잠겨 있지만, 엔터 등으로 새어 나갈
    // 여지를 남기지 않는다 — 어드민 화면에서 신청이 나가면 사고다.
    if (preview) return;
    // 추가 필드는 RHF 밖이라 rules를 쓸 수 없다 — 여기서 검증하고 서버가 같은 함수로
    // 재검증한다. 라벨은 활성 로케일로 해석해 문구에 넣는다("희망 촬영 시간대를
    // 입력해주세요").
    const answerError = validateExtraApplicationAnswers(extraFields, extraDrafts, (f) =>
      pickLocale(locale, f.label),
    );
    setExtraError(answerError);
    if (answerError) return;
    // 인원은 셀렉트가 범위를 제한하지만 값이 상한 밖으로 새어 나갈 여지를 남기지
    // 않는다(기준인원이 도중에 줄어든 경우 등) — 서버와 같은 함수로 한 번 더 본다.
    const headcountError = validateApplicationHeadcount(campaign, {
      numAdults: collectsHeadcount ? Number(data.numAdults) : 0,
      numChildren: collectsHeadcount ? Number(data.numChildren) : 0,
    });
    if (headcountError) {
      setServerError(headcountError);
      return;
    }
    if (!hasSavedPhone) {
      setServerError(PHONE_REQUIRED_TO_APPLY_MESSAGE);
      return;
    }
    setServerError(null);
    startTransition(async () => {
      const result = await applyToCampaignAction({
        campaignId: campaign.id,
        // 미등록 필수 채널만 보낸다. 등록 채널은 서버가 프로필 값을 쓴다.
        blogUrl: isInputSlot('blog') ? data.blogUrl.trim() : undefined,
        instagramUrl: isInputSlot('instagram') ? data.instagramUrl.trim() : undefined,
        youtubeUrl: isInputSlot('youtube') ? data.youtubeUrl.trim() : undefined,
        extraAnswers: toExtraApplicationAnswers(extraFields, extraDrafts),
        visitDate: data.visitDate,
        applicantTime: campaign.collectsApplicantTime ? data.applicantTime : undefined,
        // 인원을 받지 않는 타입(기자단)은 폼이 필드를 그리지 않는다. 언마운트해도
        // react-hook-form은 기본값(성인 1명)을 들고 있어 그대로 보내면 서버가
        // 거부하므로 여기서 0으로 덮는다.
        numAdults: collectsHeadcount ? Number(data.numAdults) : 0,
        numChildren: collectsHeadcount ? Number(data.numChildren) : 0,
      });

      if (!result.ok) {
        setServerError(result.error);
        return;
      }

      toast.success('지원이 완료되었습니다!', {
        description: SELECTION_RESULT_NOTICE,
      });
      onClose();
    });
  };

  // 필수 채널의 등록 URL이 형식 규칙에 맞지 않으면 폼 대신 재등록 안내만 띄운다.
  // 아무것도 입력하기 전이라 내 정보로 넘어가도 잃을 내용이 없다. 서버도 같은
  // 판정으로 막는다(폼을 띄워 둔 사이 프로필이 바뀐 경우).
  if (!preview && blockingSlots.length > 0) {
    return <ReregisterSocialNotice slots={blockingSlots} profileEditHref={profileEditHref} />;
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      {/* 미리보기 잠금은 입력마다 disabled를 다는 대신 fieldset 기본 동작을 쓴다 —
          Radix 컨트롤도 내부가 button이라 함께 잠긴다. 브라우저 기본 여백·테두리는
          제거하고 원래 form이 갖던 space-y-6를 여기로 옮긴다. */}
      <fieldset disabled={!!preview} className="m-0 min-w-0 space-y-6 border-0 px-0 pb-4">
        {!preview && (
          <div className="bg-muted/50 space-y-1 rounded-md p-3 text-sm">
            <div>
              <span className="text-muted-foreground">이름:</span> {prefill.name}
            </div>
            <div>
              <span className="text-muted-foreground">이메일:</span> {prefill.email}
            </div>
          </div>
        )}

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="phone">연락처 *</Label>
            {/* 표시 전용 — 연락처 등록·변경은 휴대폰 인증을 거치는 「내 정보」가 유일한
                통로다(서버는 폼 값을 받지 않는다). */}
            {hasSavedPhone ? (
              <>
                <Input id="phone" value={prefill.phone} readOnly className="bg-muted/50" />
                <p className="text-muted-foreground text-xs">
                  번호를 바꾸려면{' '}
                  <Link href="/me/profile" className="underline">
                    내 정보
                  </Link>
                  에서 휴대폰 인증 후 변경해주세요.
                </p>
              </>
            ) : (
              <p className="text-destructive text-sm">
                {PHONE_REQUIRED_TO_APPLY_MESSAGE}{' '}
                <Link href="/me/profile" className="underline">
                  내 정보로 이동
                </Link>
              </p>
            )}
          </div>

          {socialSlots.length > 0 && (
            <div className="space-y-3">
              {socialSlots.map((slot) =>
                slot.kind === 'registered' ? (
                  <RegisteredSocialField
                    key={slot.platform}
                    slot={slot}
                    social={prefill.socials?.[slot.platform]}
                  />
                ) : (
                  <div key={slot.platform} className="space-y-2">
                    <Label htmlFor={`${slot.platform}Url`}>
                      {SOCIAL_PLATFORM_LABEL[slot.platform]} URL *
                    </Label>
                    <Input
                      id={`${slot.platform}Url`}
                      {...register(`${slot.platform}Url`, {
                        required: `${SOCIAL_PLATFORM_LABEL[slot.platform]} URL을 입력해주세요`,
                      })}
                      placeholder={SOCIAL_URL_PLACEHOLDER[slot.platform]}
                    />
                    {errors[`${slot.platform}Url`] && (
                      <p className="text-destructive text-sm">
                        {errors[`${slot.platform}Url`]?.message}
                      </p>
                    )}
                    {slot.platform === 'blog' && <NaverBlogStatus state={blogCheck} />}
                    {slot.platform === 'instagram' && (
                      <InstagramAccountStatus state={instagramCheck} />
                    )}
                    {slot.platform === 'youtube' && <YouTubeChannelStatus state={youtubeCheck} />}
                    <p className="text-muted-foreground text-xs">
                      입력한 URL은 내 정보에 저장되어 다음 신청부터 자동으로 쓰입니다.
                    </p>
                  </div>
                ),
              )}
              {hasRegisteredSlot && !preview && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-muted-foreground text-xs">
                    등록된 소셜미디어는 내 정보에서 수정할 수 있습니다.
                  </p>
                  <Button type="button" variant="outline" size="sm" asChild>
                    <Link href={profileEditHref}>
                      <UserPen className="mr-1 h-3.5 w-3.5" />내 정보에서 수정하기
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          )}

          <div className={`grid gap-4 ${campaign.collectsApplicantTime ? 'sm:grid-cols-2' : ''}`}>
            <div className="space-y-2">
              <Label htmlFor="visitDate">
                <Calendar className="mr-1 inline h-4 w-4" />
                {visitDateNote ? `${visitDateLabel} ${visitDateNote}` : visitDateLabel} *
              </Label>
              <Controller
                name="visitDate"
                control={control}
                rules={{
                  required: `${visitDateLabel}을 선택해주세요`,
                  // 달력이 이미 막지만, 오늘을 넘겨 자정이 지나는 경우처럼 폼을 열어둔
                  // 사이 값이 과거가 될 수 있어 제출 시점에 다시 본다. 이용 가능
                  // 기간·불가일도 서버가 같은 함수로 재검증한다.
                  validate: (v) =>
                    v < earliestApplicableDate()
                      ? `${visitDateLabel}은 ${earliestApplicableDate()} 이후로 선택해주세요`
                      : (validateVisitDateInWindow(v, visitWindow, visitDateLabel) ?? true),
                }}
                render={({ field }) => (
                  <DatePicker
                    id="visitDate"
                    value={field.value}
                    onChange={field.onChange}
                    placeholder={`${visitDateLabel} 선택`}
                    fromDate={visitWindowFromDate(visitWindow, earliest)}
                    toDate={visitWindow.endAt}
                    disabledDates={visitWindow.blockedDates}
                    aria-invalid={Boolean(errors.visitDate)}
                  />
                )}
              />
              <p className="text-muted-foreground text-xs">{applicationFloorNotice()}</p>
              {visitWindowNoticeText && (
                <p className="text-muted-foreground text-xs">{visitWindowNoticeText}</p>
              )}
              {errors.visitDate && (
                <p className="text-destructive text-sm">{errors.visitDate.message}</p>
              )}
            </div>

            {campaign.collectsApplicantTime && (
              <div className="space-y-2">
                <Label htmlFor="applicantTime">
                  <Clock className="mr-1 inline h-4 w-4" />
                  방문 시간 *
                </Label>
                <Controller
                  name="applicantTime"
                  control={control}
                  rules={{ required: '방문 시간을 선택해주세요' }}
                  render={({ field }) => (
                    <VisitTimePicker
                      id="applicantTime"
                      value={field.value}
                      onChange={field.onChange}
                    />
                  )}
                />
                <p className="text-muted-foreground text-xs">30분 단위로만 선택할 수 있습니다.</p>
                {errors.applicantTime && (
                  <p className="text-destructive text-sm">{errors.applicantTime.message}</p>
                )}
              </div>
            )}
          </div>

          {/* 기자단은 업장을 방문하지 않아 인원 개념이 없다 — 필드를 아예 그리지 않고
            0/0으로 저장한다(2026-08-10 회의). 언마운트해도 react-hook-form은 기본값을
            들고 있으므로 제출 payload에서 명시적으로 0으로 덮는다. 서버도 같은 규칙으로
            재검증한다. */}
          {collectsHeadcount && (
            <HeadcountPicker
              idPrefix=""
              limit={headcountLimit}
              storeUrl={campaign.storeUrl}
              numAdults={numAdults}
              numChildren={numChildren}
              onChange={(next) => {
                setValue('numAdults', next.numAdults, { shouldDirty: true });
                setValue('numChildren', next.numChildren, { shouldDirty: true });
              }}
              preview={!!preview}
            />
          )}
        </div>
      </fieldset>

      {/* 편집 UI가 들어갈 자리라 위 fieldset **바깥**이다 — 안에 두면 미리보기
          잠금이 편집 컨트롤(필드 추가·편집·삭제)까지 잠근다. 중첩 fieldset으로는
          되살릴 수 없다: disabled는 조상 fieldset에서 내려오고 후손이 못 푼다. */}
      {/* 캠페인이 정의한 추가 수집 필드 — 기본 항목 **아래**, 동의 사항 **위**에 둔다.
          동의는 폼의 마지막 행동이라 그 뒤에 입력을 두면 순서가 어긋난다.
          어드민 편집 화면에서는 이 자리에 편집 UI가 들어간다(같은 위치여야 관리자가
          "신청자에게 어디에 보이는지"를 그대로 본다). */}
      {preview ? (
        <div className="border-t pt-4">{preview.extraFieldsSlot}</div>
      ) : (
        extraFields.length > 0 && (
          <div className="border-t pt-4">
            <ExtraAnswerFields
              fields={extraFields}
              drafts={extraDrafts}
              onChange={(next) => {
                setExtraDrafts(next);
                // 고치는 즉시 에러를 걷어 준다 — 제출을 다시 눌러야 사라지면 답답하다.
                if (extraError) setExtraError(null);
              }}
              locale={locale}
              disabled={pending}
            />
            {extraError && <p className="text-destructive mt-2 text-sm">{extraError}</p>}
          </div>
        )
      )}

      {!preview && (
        <div className="space-y-3 border-t pt-4">
          <h4 className="text-sm">동의 사항</h4>

          {/* 전체동의 — drives all required rows; visual state mirrors the
            three required items so toggling individuals updates this. */}
          <label className="border-border bg-muted/40 flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2">
            <Checkbox
              id="agreeAll"
              checked={allChecked}
              onCheckedChange={(v) => onToggleAll(v === true)}
            />
            <span className="text-sm font-medium">필수 약관 전체 동의</span>
          </label>

          <div className="space-y-3">
            {REQUIRED_AGREEMENTS.map(({ key, label, detailHref }) => (
              <AgreementRow
                key={key}
                name={key}
                control={control}
                label={label}
                detailHref={detailHref}
              />
            ))}
          </div>
        </div>
      )}

      {serverError && <p className="text-destructive text-sm">{serverError}</p>}

      {!preview && (
        <div className="flex gap-3">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            onClick={onClose}
            disabled={pending}
          >
            취소
          </Button>
          <Button type="submit" className="flex-1" disabled={pending || !allChecked}>
            {pending ? '제출 중...' : '지원하기'}
          </Button>
        </div>
      )}
    </form>
  );
}

// Wraps Radix Checkbox in a react-hook-form Controller so the form actually
// tracks its value. Plain {...register(...)} doesn't work — Radix uses
// onCheckedChange, not the native onChange that register forwards.
const SOCIAL_URL_PLACEHOLDER: Record<SocialPlatform, string> = {
  blog: 'https://blog.naver.com/yourname',
  instagram: 'https://instagram.com/yourname',
  youtube: 'https://youtube.com/@yourname',
};

// 등록 채널 — 읽기 전용. 스냅샷이 있으면 지원자 화면과 같은 행(채널명·지표·링크·
// 블로그 소유권 「인증됨」)으로, 없으면 URL만 보여준다.
function RegisteredSocialField({
  slot,
  social,
}: {
  slot: Extract<ApplicationSocialSlot, { kind: 'registered' }>;
  social: VerifiedSocialMap[SocialPlatform];
}) {
  return (
    <div className="bg-muted/50 space-y-1 rounded-md p-3">
      {social && social.url === slot.url ? (
        <VerifiedSocialRow social={social} showVerified={false} />
      ) : (
        <div className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="shrink-0 font-medium">{SOCIAL_PLATFORM_LABEL[slot.platform]}</span>
          <span className="text-muted-foreground truncate">{slot.url}</span>
        </div>
      )}
      {!slot.required && (
        <p className="text-muted-foreground text-xs">이 캠페인의 필수 채널은 아닙니다.</p>
      )}
    </div>
  );
}

// 필수 채널의 등록 URL이 형식 규칙에 맞지 않을 때 폼 대신 보여주는 안내.
function ReregisterSocialNotice({
  slots,
  profileEditHref,
}: {
  slots: Extract<ApplicationSocialSlot, { kind: 'registered' }>[];
  profileEditHref: string;
}) {
  return (
    <div className="space-y-4">
      <div className="border-destructive/40 bg-destructive/5 space-y-3 rounded-md border p-4">
        <p className="flex items-center gap-1.5 font-medium">
          <AlertCircle className="text-destructive h-4 w-4 shrink-0" />
          소셜미디어 URL을 다시 등록해주세요
        </p>
        <ul className="space-y-2 text-sm">
          {slots.map((slot) => (
            <li key={slot.platform} className="space-y-0.5">
              <p>{reregisterSocialMessage(slot.platform)}</p>
              <p className="text-muted-foreground text-xs break-all">
                등록된 URL: {slot.url} · {slot.formatError}
              </p>
            </li>
          ))}
        </ul>
      </div>
      <Button className="w-full" asChild>
        <Link href={profileEditHref}>
          <UserPen className="mr-1 h-4 w-4" />내 정보에서 수정하기
        </Link>
      </Button>
      <p className="text-muted-foreground text-center text-xs">
        수정을 마치면 이 캠페인 신청 화면으로 바로 돌아올 수 있습니다.
      </p>
    </div>
  );
}

function AgreementRow({
  name,
  control,
  label,
  detailHref,
}: {
  name: RequiredAgreementKey;
  control: Control<ApplicationFormValues>;
  label: string;
  detailHref?: string;
}) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Controller
          name={name}
          control={control}
          rules={{ required: true }}
          render={({ field }) => (
            <Checkbox
              id={name}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
          )}
        />
        <Label htmlFor={name} className="cursor-pointer leading-relaxed">
          {label} *
        </Label>
      </div>
      {detailHref && (
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="text-muted-foreground h-7 shrink-0 px-2 text-xs"
        >
          <Link href={detailHref} target="_blank" rel="noopener noreferrer">
            자세히 보기
            <ExternalLink className="ml-1 h-3 w-3" />
          </Link>
        </Button>
      )}
    </div>
  );
}
