'use client';

import {
  ArrowLeft,
  Building2,
  Calendar,
  CalendarCheck,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Megaphone,
  PenSquare,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { Fragment, useEffect, useState } from 'react';

import { ApplicationForm } from '@/components/ApplicationForm';
import { BlockedApplyButton } from '@/components/BlockedApplyButton';
import {
  CampaignTypeBadge,
  CityBadge,
  ManuscriptFeeBadge,
  PaidArticleKindBadge,
  ThemeBadge,
} from '@/components/CampaignBadges';
import { CampaignBodyHtml } from '@/components/CampaignBodyHtml';
import type { ApplicantContext } from '@/components/CampaignBrowser';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { CampaignBodyHtmlMap } from '@/lib/campaign-body-html';
import {
  APPLICATION_LEAD_DAYS,
  campaignClosureReason,
  formatPaidArticleFee,
  getCampaignBodySections,
  isPaidArticle,
  keywordHashtag,
  paysManuscriptFee,
  RETURN_CONTENT_WINDOW_DAYS,
  type Campaign,
  type CampaignBodyKey,
} from '@/lib/domain';
import { APPLY_RESUME_PARAM } from '@/lib/social/application-socials';

// 본문 섹션 제목. 테마의 기본 h3(18px)와 같은 크기다 — 이전엔 text-sm(14px)이라
// 리치텍스트 본문(15px, index.css)보다 **작아서** 제목과 본문의 위계가 뒤집혀 있었다.
// 제목 24px(h1) > 섹션 18px > 본문 15px > 보조 14px(업체명·사이드바) 순서를 지킨다.
// 여섯 군데(소개·본문 섹션·지도 2곳·추가 섹션·키워드 칩)가 같은 제목이라 한 곳에 둔다.
const SECTION_TITLE_CLASS = 'mb-3 text-lg font-semibold';

// Message key per body-section, for the standard (sponsorship/event) order.
// paid_article overrides the first two (see sectionLabel below).
const SECTION_LABEL_KEY: Record<CampaignBodyKey, string> = {
  requirementsBody: 'campaign.applicationConditions',
  benefitsBody: 'campaign.detailsProvided',
  contentGuideBody: 'campaign.contentGuide',
  linksBody: 'campaign.requiredLinks',
  noticeBody: 'campaign.importantNotes',
  visitReservationBody: 'campaign.visitReservation',
};

// YYYY-MM-DD (storage) → locale-aware display. Built from string parts (no Date
// object) so there's no timezone shift.
function formatDate(locale: string, yyyyMmDd: string): string {
  const [y, m, d] = yyyyMmDd.split('-');
  if (locale === 'ko') return `${y}년 ${m}월 ${d}일`;
  if (locale === 'vi') return `${d}/${m}/${y}`;
  return `${m}/${d}/${y}`; // en
}

function formatDateRange(locale: string, start: string, end: string): string {
  const [startY, startM, startD] = start.split('-');
  const [endY, endM, endD] = end.split('-');
  // Korean drops the trailing year when both endpoints share it, to keep the
  // sidebar value on one line.
  if (locale === 'ko' && startY === endY) {
    return `${startY}년 ${startM}월 ${startD}일 ~ ${endM}월 ${endD}일`;
  }
  return `${formatDate(locale, start)} ~ ${formatDate(locale, end)}`;
}

// CampaignBrowser와 같은 값을 받으므로 정의를 나눠 갖지 않는다 — 한쪽에 필드를
// 더하고 다른 쪽을 잊으면 타입이 조용히 갈린다(실제로 onboarded에서 겪음).
export type { ApplicantContext };

// Section labels + order come from getCampaignBodySections in the domain
// layer — paid_article gets 원고료/신청 조건 first, sponsorship/event include
// 유의사항 at the end. Each section renders only when the campaign has content,
// which is now signalled by the section's key being present in `bodyHtml`
// (renderCampaignBodyHtml omits empty ones).

export function CampaignDetailView({
  campaign,
  applicantCount,
  applicant,
  today,
  readOnly = false,
  mapEmbedSrc,
  bodyHtml,
  resumeApply = false,
}: {
  campaign: Campaign;
  // KST 오늘(YYYY-MM-DD). 서버 페이지가 kstToday()로 계산해 내려준다 — 마감 판정의
  // 기준일이고, 클라이언트에서 new Date()로 잡으면 자정 경계에서 SSR과 어긋난다.
  today: string;
  // brandName is intentionally unused now that businessName is a Campaign field —
  // kept as a prop for callers that still pass it; remove once they're migrated.
  brandName?: string | null;
  applicantCount: number;
  applicant: ApplicantContext | null;
  // Admin archive preview (soft-deleted campaigns): replaces the apply CTA with
  // a disabled placeholder so no live application affordance shows.
  readOnly?: boolean;
  // Google Maps embed iframe src (food·massage only). Built server-side via
  // buildMapEmbedSrc so the API key stays in the runtime env; null/undefined =
  // no map rendered.
  mapEmbedSrc?: string | null;
  // Body sections serialized to HTML by renderCampaignBodyHtml on the server.
  // This component is a client component and so cannot render the async
  // server-only serializer itself; taking the strings keeps the body in the
  // initial HTML (it used to be client-only, invisible to crawlers).
  bodyHtml: CampaignBodyHtmlMap;
  // 신청 폼에서 내 정보로 갔다가 돌아왔다(?apply=1). 지금도 신청할 수 있으면 신청
  // 모달을 바로 연다 — 최신 프로필로 다시 그려진 폼이다.
  resumeApply?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();

  const closureReason = campaignClosureReason(campaign, today);
  const isClosed = closureReason !== null;
  // ApplyCallToAction이 신청 버튼을 띄우는 조건과 같다.
  const canOpenApply =
    !readOnly &&
    !isClosed &&
    applicant?.role === 'influencer' &&
    applicant.onboarded &&
    !applicant.appliedCampaignIds.includes(campaign.id);
  const [applyOpen, setApplyOpen] = useState(() => resumeApply && canOpenApply);

  // 재개 표식은 한 번 쓰고 주소에서 지운다 — 남아 있으면 새로고침·공유할 때마다
  // 모달이 다시 열린다.
  useEffect(() => {
    if (!resumeApply) return;
    const url = new URL(window.location.href);
    url.searchParams.delete(APPLY_RESUME_PARAM);
    window.history.replaceState(
      window.history.state,
      '',
      `${url.pathname}${url.search}${url.hash}`,
    );
  }, [resumeApply]);

  // 본문 섹션 목록과, 그 안에 「방문 및 예약 안내」가 있는지. 지도를 어디에 붙일지가
  // 여기서 갈린다 — 체험단 계열은 방문 섹션 뒤, 기자단은 본문 맨 뒤.
  const bodySections = getCampaignBodySections(campaign.campaignType);
  const hasVisitSection = bodySections.some((s) => s.key === 'visitReservationBody');
  // Progress uses applicantCount over totalSpots to match the public
  // "지원 현황" framing used on cards. Number text can exceed 100 %
  // (over-subscribed campaigns) but the bar width clamps at 100 % so it
  // doesn't overflow the container.
  const fillPercent = campaign.totalSpots > 0 ? (applicantCount / campaign.totalSpots) * 100 : 0;
  const barPercent = Math.min(100, fillPercent);

  const applicationPeriod = campaign.isAlwaysOpen
    ? t('campaign.alwaysOpen')
    : campaign.applicationStartAt && campaign.applicationEndAt
      ? formatDateRange(locale, campaign.applicationStartAt, campaign.applicationEndAt)
      : '';
  // 콘텐츠 등록기간은 **날짜가 아니라 규칙**이다(contentDueAtFor와 같은 두 갈래).
  // 체험단은 마감이 리턴 대기 전환일에서 나오므로 지원 시점에 날짜를 적을 수 없고,
  // 기자단은 신청자가 고르는 발행 가능일에 달려 캠페인 단위 날짜가 없다.
  //
  // 예전에는 관리자가 캠페인에 적어 둔 등록기간을 그대로 띄웠는데, 그 값은 실제 마감과
  // 무관해 어긋나기만 했다(상시모집이면 "콘텐츠 가이드 본문 참고"로 떠넘기기까지 했다).
  // 일수를 문구에 박지 않고 상수를 넘긴다: 화면과 계산이 따로 놀지 않게 한다.
  const contentPeriod = t(
    isPaidArticle(campaign.campaignType)
      ? 'campaign.contentPeriodRulePaid'
      : 'campaign.contentPeriodRule',
    { days: RETURN_CONTENT_WINDOW_DAYS },
  );
  // 이용 가능 기간 — 콘텐츠 등록기간과 같은 규약으로 **없으면 행을 그리지 않는다**.
  // isAlwaysOpen을 보지 않는다: 상시모집이면서 특정 기간만 이용 가능한 캠페인이
  // 정상이라 "상시모집" 문구로 대체할 값이 아니다.
  // 불가 날짜는 나열하지 않고 한 줄 꼬리표만 붙인다 — 수십 개가 지정된 캠페인이면
  // 사이드바 한 칸이 날짜 목록으로 가득 찬다. 실제 목록은 신청 폼 달력이 보여준다.
  const { startAt: visitStartAt, endAt: visitEndAt, blockedDates } = campaign.visitWindow;
  const visitPeriod =
    visitStartAt && visitEndAt
      ? formatDateRange(locale, visitStartAt, visitEndAt) +
        (blockedDates.length > 0 ? ` (${t('campaign.visitPeriodExcluded')})` : '')
      : null;
  // 선정자 발표일. 날짜를 지정한 캠페인은 그 날짜를, 상시모집은 실제 통보 시점을 적는다
  // — 예전의 "콘텐츠 가이드 본문 참고"는 통보 시점을 알고 싶어 보는 자리에서 답을 다른
  // 문서로 넘기는 표기였다.
  const announceLabel = campaign.isAlwaysOpen
    ? t('campaign.announceAlimtalkNote')
    : campaign.announceAt
      ? formatDate(locale, campaign.announceAt)
      : '';

  return (
    <div className="container mx-auto max-w-6xl px-4 py-8">
      <Button asChild variant="ghost" size="sm" className="mb-4">
        <Link href="/">
          <ArrowLeft className="mr-2 h-4 w-4" />
          {t('campaign.backToList')}
        </Link>
      </Button>

      {/* 2-column on lg+, single column on mobile. The sidebar uses self-start
          + sticky so the apply CTA floats next to the long body. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* min-w-0: grid 자식 기본 min-width:auto가 넓은 본문 콘텐츠만큼 늘어나
            가로 넘침을 만들던 것을 막는다(자식이 트랙 폭으로 줄어들 수 있게). */}
        <Card className="min-w-0">
          <CardHeader>
            <div className="mb-2 flex flex-wrap items-start gap-2">
              <CampaignTypeBadge type={campaign.campaignType} closed={isClosed} />
              {/* 유형 뱃지 바로 뒤 — "기자단 · 상단 노출 업로드형"으로 한 덩어리로
                  읽힌다. 상단 노출 여부가 원고료 지급 조건이라 신청 전에 보여야 한다. */}
              {campaign.paidArticleKind && <PaidArticleKindBadge kind={campaign.paidArticleKind} />}
              {/* 원고료 지급 체험단·PRO — 목록 카드와 같은 라벨을 유형 뱃지 옆에 둔다. */}
              <ManuscriptFeeBadge campaign={campaign} />
              <CityBadge city={campaign.city} />
              <ThemeBadge theme={campaign.theme} />
              {isClosed && <Badge variant="destructive">{t('enums.status.closed')}</Badge>}
            </div>
            {/* 캠페인 제목은 이 문서의 h1이다. CardTitle을 쓰면 h4가 나와서
                크롤러가 페이지 주제를 잡지 못한다(문서에 h1이 없고 h3부터 시작).
                CardTitle은 <h4 data-slot="card-title" className={cn('leading-none',
                className)}>이므로 요소 이름만 바꾸면 클래스·data-slot이 같아
                시각적으로 동일하다. ui/card.tsx는 전역 프리미티브라 손대지 않는다. */}
            <h1 data-slot="card-title" className="text-2xl leading-none">
              {campaign.title}
            </h1>
            <div className="text-muted-foreground mt-2 flex items-center gap-2 text-sm">
              <Building2 className="h-4 w-4" />
              {campaign.businessName}
            </div>
          </CardHeader>

          {/* divide-y stamps a horizontal border between sibling sections;
              padding is moved off the parent so each section owns its own
              top/bottom space and the dividers fall in the visual gap. */}
          <CardContent className="divide-border divide-y [&>section]:py-6 [&>section]:first:pt-0 [&>section]:last:pb-0">
            <section>
              <h3 className={SECTION_TITLE_CLASS}>{t('campaign.introduction')}</h3>
              {/* campaign-body-text: 리치텍스트 본문과 같은 크기·행간(index.css).
                  평문 섹션만 14px로 남으면 같은 화면에서 문단 크기가 갈린다. */}
              <p className="campaign-body-text text-muted-foreground break-words whitespace-pre-wrap">
                {campaign.intro}
              </p>
            </section>

            {campaign.detailImageUrls.length > 0 && (
              <DetailImageSection srcs={campaign.detailImageUrls} title={campaign.title} />
            )}

            {bodySections.map(({ key }) => {
              const sectionHtml = bodyHtml[key];
              // 지도는 "방문 및 예약 안내"(visitReservationBody) 바로 뒤에 붙인다. 서버가
              // showMap + mapQuery + API 키가 세 개 다 있을 때만 mapEmbedSrc를 넘겨준다.
              // 본문(방문및예약안내)이 비어 있어도 지도는 이 위치에 표시.
              // 방문 섹션이 없는 유형(기자단)은 아래 루프 밖에서 맨 뒤에 붙인다.
              const showMapHere = key === 'visitReservationBody' && !!mapEmbedSrc;
              // 섹션 리치텍스트 **위에** 한 줄로 얹히는 요약값 — 원고료 금액과 콘텐츠
              // 가이드 한 줄 요약. 둘 다 본문 안에 문장으로 섞여 있던 값을 구조화한
              // 것이라(알림톡 치환에도 쓰인다) 본문보다 위에 오고, 본문이 비어 있어도
              // 이 줄만으로 섹션이 성립한다.
              //
              // 원고료를 지급하는 체험단·PRO(2026-11-27)도 같은 자리에 금액을 얹되,
              // 섹션 제목이 「원고료」가 아니라 「제공 내역」이므로 「원고료 350,000원」처럼
              // 무엇의 금액인지를 붙인다 — 체험 혜택과 원고료가 함께 읽혀야 한다.
              const headline =
                key === 'benefitsBody' && campaign.paidArticleFee
                  ? isPaidArticle(campaign.campaignType)
                    ? formatPaidArticleFee(campaign.paidArticleFee)
                    : paysManuscriptFee(campaign.campaignType, campaign.paidArticleFee)
                      ? t('campaign.cardFee', {
                          amount: formatPaidArticleFee(campaign.paidArticleFee),
                        })
                      : undefined
                  : key === 'contentGuideBody'
                    ? campaign.contentGuideSummary
                    : undefined;
              if (!sectionHtml && !headline && !showMapHere) return null;
              // 기자단만 benefitsBody 라벨이 다르다(원고료 vs 제공 내역). 신청 조건은
              // 2026-08-13 결정으로 두 유형이 같은 키를 쓰므로 분기가 사라졌다.
              const label =
                campaign.campaignType === 'paid_article' && key === 'benefitsBody'
                  ? t('campaign.feeSection')
                  : t(SECTION_LABEL_KEY[key]);
              return (
                <Fragment key={key}>
                  {/* 필수 삽입 키워드·해시태그는 본문 섹션이 아니라 별도 칩 목록이다 —
                게시물에 그대로 넣어야 하는 문자열이라 눈으로 집어 복사할 수 있어야 한다.
                둘을 나눠 보여 주는 이유는 쓰이는 자리가 다르기 때문이다: 키워드는 제목에,
                해시태그는 본문 태그에. 제목 자동 검사도 키워드만 본다. */}
                  {key === 'linksBody' && (
                    <>
                      {campaign.requiredKeywords.length > 0 && (
                        <KeywordChips
                          title={t('campaign.requiredKeywords')}
                          values={campaign.requiredKeywords}
                        />
                      )}
                      {campaign.requiredHashtags.length > 0 && (
                        <KeywordChips
                          title={t('campaign.requiredHashtags')}
                          values={campaign.requiredHashtags}
                        />
                      )}
                    </>
                  )}
                  {(sectionHtml || headline) && (
                    <section>
                      <h3 className={SECTION_TITLE_CLASS}>{label}</h3>
                      {headline && (
                        // 금액은 이 캠페인의 핵심 수치라 섹션 제목(18px)보다도 크게
                        // 잡는다. 가이드 요약은 본문을 여는 리드 문장이라 본문(15px)
                        // 바로 위 한 단계(16px)에서 굵기로만 구분한다.
                        <p
                          className={
                            key === 'benefitsBody'
                              ? 'mb-2 text-xl font-bold'
                              : 'mb-2 text-base font-medium'
                          }
                        >
                          {headline}
                        </p>
                      )}
                      {sectionHtml && <CampaignBodyHtml html={sectionHtml} />}
                    </section>
                  )}
                  {showMapHere && (
                    <section>
                      <h3 className={SECTION_TITLE_CLASS}>{t('campaign.mapLocation')}</h3>
                      {/* 호스트는 embed 헬퍼에서 하드코딩(www.google.com), referrerPolicy는
                          키의 HTTP 리퍼러 제한 동작에 필요. */}
                      <div className="overflow-hidden rounded-md border">
                        <iframe
                          src={mapEmbedSrc}
                          title={t('campaign.mapLocation')}
                          loading="lazy"
                          referrerPolicy="strict-origin-when-cross-origin"
                          allowFullScreen
                          className="h-64 w-full border-0"
                        />
                      </div>
                    </section>
                  )}
                </Fragment>
              );
            })}

            {/* 방문 및 예약 안내 섹션이 없는 유형(기자단)에서 지도를 켠 경우 — 붙일
                자리가 없으므로 본문 맨 뒤에 둔다. CardContent가 직계 <section>에만
                구분선·패딩을 먹이므로 감싸는 요소를 두지 않는다. */}
            {!hasVisitSection && mapEmbedSrc && (
              <section>
                <h3 className={SECTION_TITLE_CLASS}>{t('campaign.mapLocation')}</h3>
                <div className="overflow-hidden rounded-md border">
                  <iframe
                    src={mapEmbedSrc}
                    title={t('campaign.mapLocation')}
                    loading="lazy"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                    className="h-64 w-full border-0"
                  />
                </div>
              </section>
            )}

            {/* 관리자가 추가한 텍스트 필드 — 고정 섹션(지도 포함) 전부 **아래**에 붙는다.
                CardContent가 `divide-y [&>section]:py-6`이라 구분선·패딩이 붙으려면
                **직계 <section>**이어야 한다 — 감싸는 <div>를 하나라도 두면 구분선이
                조용히 사라진다.
                평문이므로 CampaignBodyView가 아니라 소개 섹션과 같은
                <p whitespace-pre-wrap>으로 그린다 — 줄바꿈은 살리고 서식은 없다. */}
            {campaign.extraSections.map((x, i) => (
              <section key={`extra-section-${i}`}>
                <h3 className={SECTION_TITLE_CLASS}>{x.label}</h3>
                <p className="campaign-body-text text-muted-foreground break-words whitespace-pre-wrap">
                  {x.value}
                </p>
              </section>
            ))}
          </CardContent>
        </Card>

        <aside className="min-w-0 space-y-4 self-start lg:sticky lg:top-20">
          <Card>
            <CardContent className="space-y-3 p-4">
              {/* 행 하나가 곧 2열 그리드다(SidebarStat) — 라벨은 왼쪽 열, 값은 오른쪽
                  정렬이라 값들의 오른쪽 모서리가 행마다 같은 세로선에 선다. */}
              <dl className="flex flex-col items-start gap-[6px] text-sm">
                <SidebarStat
                  icon={Calendar}
                  label={t('campaign.applicationPeriod')}
                  value={applicationPeriod}
                />
                <SidebarStat
                  icon={Megaphone}
                  label={t('campaign.announceDate')}
                  value={announceLabel}
                />
                <SidebarStat
                  icon={PenSquare}
                  label={t('campaign.contentPeriod')}
                  value={contentPeriod}
                />
                {visitPeriod !== null && (
                  <SidebarStat
                    icon={CalendarCheck}
                    label={t('campaign.visitPeriod')}
                    value={visitPeriod}
                    note={t('campaign.visitPeriodLeadNote', { days: APPLICATION_LEAD_DAYS })}
                  />
                )}
                <SidebarStat
                  icon={Users}
                  label={t('campaign.recruitCount')}
                  value={t('campaign.peopleCount', { count: campaign.totalSpots })}
                />
                <SidebarStat
                  icon={Users}
                  label={t('campaign.currentApplicants')}
                  value={t('campaign.peopleCount', { count: applicantCount })}
                />
                {/* 관리자가 추가한 일정 필드 — 고정 5줄 **아래**에만 붙는다(순서는
                    추가 필드끼리만 관리자가 정한다). 표시 전용이라 어떤 판정에도 쓰이지
                    않는다: 여기 적힌 날짜가 마감을 앞당기지 않는다.
                    아이콘은 CalendarDays 고정 — 이 슬롯의 추가 필드는 구조상 전부
                    날짜이고, 아이콘 키를 JSON에 담으면 코드가 그 문자열을 읽어 컴포넌트로
                    매핑해야 해서 "표시 전용" 경계가 깨진다.
                    저장 형태에 id를 두지 않는다(아무도 읽지 않는 값이라). 이 목록은 읽기
                    전용이고 렌더 중 재정렬되지 않으므로 인덱스 키로 충분하다. */}
                {campaign.extraSchedules.map((x, i) => (
                  <SidebarStat
                    key={`extra-schedule-${i}`}
                    icon={CalendarDays}
                    label={x.label}
                    value={
                      x.endAt
                        ? formatDateRange(locale, x.startAt, x.endAt)
                        : formatDate(locale, x.startAt)
                    }
                  />
                ))}
              </dl>

              {!isClosed && (
                <div className="space-y-1 pt-1">
                  <div className="text-muted-foreground flex items-center justify-between text-xs">
                    <span>{t('campaign.progressRate')}</span>
                    <span>{Math.round(fillPercent)}%</span>
                  </div>
                  <div className="bg-secondary h-2 w-full overflow-hidden rounded-full">
                    <div
                      className="bg-primary h-full transition-all"
                      style={{ width: `${barPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {readOnly ? (
                <Button className="w-full" size="lg" variant="outline" disabled>
                  {t('campaign.deletedReadOnly')}
                </Button>
              ) : (
                <ApplyCallToAction
                  campaignId={campaign.id}
                  isClosed={isClosed}
                  applicant={applicant}
                  onApply={() => setApplyOpen(true)}
                />
              )}
              {/* 고를 날짜가 없어 마감된 건만 사유를 덧붙인다. 종료일 경과·수동 마감은
                  「마감」 뱃지로 충분하지만, 이 건은 기간이 남아 보이는데 왜 마감인지
                  알 수 없다. */}
              {!readOnly && closureReason === 'no_dates' && (
                <p className="text-muted-foreground text-center text-xs break-keep">
                  {t('campaign.closedNoDatesNote', { days: APPLICATION_LEAD_DAYS })}
                </p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>

      <Dialog open={applyOpen} onOpenChange={setApplyOpen}>
        {/* 모바일: 전체화면(h-100dvh). sm+부터 가운데 카드형. 헤더(타이틀+닫기 X)는
            고정하고 폼 본문만 스크롤되게 flex-col 구조로 — 스크롤을 내려도 타이틀과
            닫기 버튼이 계속 보인다. DialogContent 자체가 스크롤하면 절대배치된 X도
            같이 스크롤돼 사라지므로, 스크롤은 내부 본문 div가 담당한다. */}
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] max-w-none flex-col gap-0 rounded-none p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-lg">
          <DialogHeader className="shrink-0 border-b p-6 pr-12 text-left">
            <DialogTitle>{campaign.title}</DialogTitle>
            <DialogDescription>{t('campaign.applyDialogDescription')}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            {applicant?.role === 'influencer' && (
              <ApplicationForm
                campaign={campaign}
                prefill={applicant.prefill}
                onClose={() => setApplyOpen(false)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Commerce-style fold/unfold for the tall product detail images. Collapsed by
// default — shows only the top portion with a fade gradient, click "전체보기"
// to reveal the rest. Per 2026-06-04 회의록: not a lightbox modal.
// 이미지가 여러 장이면 관리자가 정한 배열 순서대로 위→아래로 이어 붙여 한 장의 긴
// 상세 이미지처럼 렌더하고, 폴드는 그 전체 스택에 한 번만 건다.
const COLLAPSED_HEIGHT_PX = 480;

function DetailImageSection({ srcs, title }: { srcs: string[]; title: string }) {
  const t = useTranslations();
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="space-y-3">
      <div
        className="relative overflow-hidden rounded-md"
        style={expanded ? undefined : { maxHeight: COLLAPSED_HEIGHT_PX }}
      >
        {srcs.map((src, i) => (
          <Image
            key={src}
            src={src}
            alt={t('campaign.detailImageAlt', { title, index: i + 1 })}
            width={1024}
            height={1024}
            sizes="(max-width: 768px) 100vw, 720px"
            // block — inline 이미지의 baseline 여백 때문에 장 사이가 벌어지는 걸 막는다.
            className="block h-auto w-full"
          />
        ))}
        {!expanded && (
          <div className="from-background pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t to-transparent" />
        )}
      </div>
      <Button variant="outline" size="lg" className="w-full" onClick={() => setExpanded((v) => !v)}>
        {expanded ? (
          <>
            {t('campaign.collapse')}
            <ChevronUp className="ml-1 h-4 w-4" />
          </>
        ) : (
          <>
            {t('campaign.expand')}
            <ChevronDown className="ml-1 h-4 w-4" />
          </>
        )}
      </Button>
    </section>
  );
}

function SidebarStat({
  icon: Icon,
  label,
  value,
  note,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  // 값 아래 오른쪽 정렬로 붙는 보조 설명 한 줄.
  note?: string;
}) {
  // 라벨 열(내용 폭) + 값 열(남는 폭) 2열 그리드. flex + justify-between으로 두면
  // 한 줄에 안 들어갈 때 **값이 통째로 다음 줄 왼쪽으로 떨어져** 라벨만 남은 줄이
  // 생긴다(「이용 가능 기간」처럼 라벨이 길고 값에 꼬리표가 붙는 행에서 실제로 그랬다).
  // 그리드면 넘치는 만큼만 값 열 안에서 접히고 오른쪽 모서리는 다른 행과 그대로 맞는다.
  //
  // items-start — 값이 두 줄이 되어도 라벨은 첫 줄에 붙어 있어야 한다.
  return (
    <div className="grid w-full grid-cols-[auto_1fr] items-start gap-x-3">
      <dt className="text-muted-foreground flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0" />
        <span className="break-keep">{label}</span>
      </dt>
      {/* break-keep은 한국어 단어 중간을 끊지 않는다(날짜는 공백에서만 접힌다).
          min-w-0이 없으면 긴 값이 열을 밀어 라벨을 찌그러뜨린다. */}
      <dd className="min-w-0 text-right font-medium break-keep">{value}</dd>
      {note && (
        <dd className="text-muted-foreground col-span-2 mt-0.5 text-right text-xs break-keep">
          {note}
        </dd>
      )}
    </div>
  );
}

function ApplyCallToAction({
  campaignId,
  isClosed,
  applicant,
  onApply,
}: {
  campaignId: string;
  isClosed: boolean;
  applicant: ApplicantContext | null;
  onApply: () => void;
}) {
  const t = useTranslations();

  // **마감보다 먼저 본다** — 목록 카드(ApplyButton)와 같은 순서다. 둘 다 해당하면
  // "내가 이미 지원했다"가 더 쓸모 있는 답이고, 마감 사실은 제목 옆 「마감」 뱃지가
  // 따로 말한다.
  if (applicant?.appliedCampaignIds.includes(campaignId)) {
    return <BlockedApplyButton reason="applied" size="lg" />;
  }

  if (isClosed) return <BlockedApplyButton reason="closed" size="lg" />;

  if (!applicant) {
    return (
      <Button asChild className="w-full" size="lg">
        <Link href={`/login?redirect=/campaigns/${campaignId}`}>{t('campaign.loginAndApply')}</Link>
      </Button>
    );
  }

  if (applicant.role !== 'influencer') {
    return (
      <Button className="w-full" size="lg" disabled>
        {t('campaign.influencerOnly')}
      </Button>
    );
  }

  // 가입 미완료 — 열람은 되지만 신청은 안 된다. 비활성 버튼으로 막고 끝내지 않고
  // 온보딩(계정 통합 결정)으로 보내, 막힌 이유와 푸는 방법을 같은 자리에서 준다.
  if (!applicant.onboarded) {
    return (
      <Button asChild className="w-full" size="lg">
        <Link href="/onboarding?blocked=1">{t('campaign.finishSignupToApply')}</Link>
      </Button>
    );
  }

  return (
    <Button className="w-full" size="lg" onClick={onApply}>
      {t('campaign.apply')}
    </Button>
  );
}

// 필수 삽입 키워드/해시태그 칩 목록. 두 목록의 마크업이 같아 한 곳에 둔다 —
// 저장은 # 없이 하고 표시할 때만 붙인다(keywordHashtag).
function KeywordChips({ title, values }: { title: string; values: string[] }) {
  return (
    <section>
      <h3 className={SECTION_TITLE_CLASS}>{title}</h3>
      <ul className="flex flex-wrap gap-1.5">
        {values.map((value) => (
          <li key={value}>
            <Badge variant="secondary" className="rounded-full text-sm font-normal">
              {keywordHashtag(value)}
            </Badge>
          </li>
        ))}
      </ul>
    </section>
  );
}
