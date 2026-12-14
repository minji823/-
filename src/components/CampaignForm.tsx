'use client';

import { MapPin } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';

import { CampaignApplicationFormDialog } from '@/components/CampaignApplicationFormDialog';
import type { CampaignBodyDoc } from '@/components/CampaignBodyEditor';
import { CampaignConfirmationFormDialog } from '@/components/CampaignConfirmationFormDialog';
import type { ExtraApplicationFieldRow } from '@/components/CampaignExtraApplicationFields';
import {
  CampaignExtraScheduleFields,
  extraScheduleRowId,
  type ExtraScheduleRow,
} from '@/components/CampaignExtraScheduleFields';
import {
  CampaignExtraSectionFields,
  extraSectionRowId,
  type ExtraSectionRow,
} from '@/components/CampaignExtraSectionFields';
import { CampaignVisitWindowFields } from '@/components/CampaignVisitWindowFields';
import { DraftRestorePrompt } from '@/components/DraftRestorePrompt';
import { KeywordTagInput } from '@/components/KeywordTagInput';
import { SortableImageField } from '@/components/SortableImageField';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { UnsavedChangesPrompt } from '@/components/UnsavedChangesGuard';
import {
  closeCampaignAction,
  createCampaignAction,
  deleteCampaignAction,
  reopenCampaignAction,
  updateCampaignAction,
} from '@/lib/actions/campaigns';
import { uploadCampaignImageAction } from '@/lib/actions/uploads';
import {
  allowsManuscriptFeeOption,
  applicationFieldConfig,
  BASE_HEADCOUNT_DEFAULT,
  BASE_HEADCOUNT_MAX,
  CAMPAIGN_DETAIL_IMAGE_MAX,
  CAMPAIGN_IMAGE_MAX_LABEL,
  CAMPAIGN_IMAGE_MIME_TYPES,
  CAMPAIGN_TYPE_LABEL,
  CAMPAIGN_TYPES,
  CITIES,
  CITY_LABEL,
  CONFIRMATION_FIELD_NOUN,
  CONTENT_GUIDE_SUMMARY_MAX_LENGTH,
  EXTRA_CONFIRMATION_FIELD_MAX,
  formatPaidArticleFee,
  getCampaignBodySections,
  isExtraApplicationFieldBlank,
  isPaidArticle,
  isReservationCampaignType,
  isThemeAllowedForCampaignType,
  noticeDefaultItems,
  PAID_ARTICLE_KIND_HINT,
  PAID_ARTICLE_KIND_LABEL,
  PAID_ARTICLE_KINDS,
  RESERVATION_OPT_OUT_LABEL,
  RESERVATION_OPT_OUT_VALUE,
  RESERVATION_SHEET_CATEGORIES,
  RESERVATION_SHEET_CATEGORY_LABEL,
  SOCIAL_PLATFORM_LABEL,
  SOCIAL_PLATFORMS,
  THEME_LABEL,
  THEMES,
  themesForCampaignType,
  toCampaignExtraScheduleInput,
  toCampaignExtraSectionInput,
  toExtraApplicationFieldInput,
  UNRESTRICTED_VISIT_WINDOW,
  validateBaseHeadcount,
  validateCampaignExtraSchedules,
  validateCampaignExtraSections,
  validateCampaignImageFile,
  validateExtraApplicationFields,
  validateStoreUrl,
  validateVisitWindow,
  type CampaignBodyKey,
  type CampaignType,
  type City,
  type PaidArticleKind,
  type ReservationManagerOption,
  type ReservationSheetCategory,
  type SocialPlatform,
  type Theme,
} from '@/lib/domain';
import { LOCALE_LABELS, LOCALES, type Locale, type LocalizedText } from '@/lib/i18n/config';
import type { CampaignEdit } from '@/lib/queries/admin';
import { useFormDraft } from '@/lib/use-form-draft';
import { useUnsavedChangesWarning } from '@/lib/use-unsaved-changes-warning';

// 유형별 유의사항 기본 문구(noticeDefaultItems)는 prisma/seed.ts와 공유한다.
// 이 빌더가 각 문자열을 BlockNote bulletListItem으로 감싸며 UUID를 새로 발급해,
// 여러 캠페인이 같은 블록 ID를 공유하지 않게 한다.
function createNoticeDefault(items: readonly string[]): CampaignBodyDoc {
  const baseProps = {
    textAlignment: 'left',
    textColor: 'default',
    backgroundColor: 'default',
  } as const;
  return items.map((text) => ({
    id: crypto.randomUUID(),
    type: 'bulletListItem',
    props: baseProps,
    content: [{ type: 'text', text, styles: {} }],
    children: [],
  })) as unknown as CampaignBodyDoc;
}

const CampaignBodyEditor = dynamic(
  () => import('@/components/CampaignBodyEditor').then((m) => m.CampaignBodyEditor),
  {
    ssr: false,
    loading: () => <div className="bg-background min-h-[300px] animate-pulse rounded-md border" />,
  },
);

// Non-localized settings live in react-hook-form; the localized text + body
// fields are held in useState below (per locale).
interface FormValues {
  campaignType: CampaignType | '';
  city: City | '';
  theme: Theme | '';
  // 기자단 종류 — campaignType이 paid_article일 때만 셀렉트가 보이고 필수다.
  // 다른 유형으로 바꾸면 ''로 비워 payload에서 null이 된다.
  paidArticleKind: PaidArticleKind | '';
  isAlwaysOpen: boolean;
  applicationStartAt: string;
  applicationEndAt: string;
  announceAt: string;
  // 콘텐츠 등록기간은 선택 항목이다 — 켤 때만 두 날짜를 받는다. 끄면 payload에서
  // 비워 보내고(저장은 null) 상세 페이지에서도 행이 사라진다.
  // 이용 가능 기간 — 신청자가 이용 희망일로 고를 수 있는 구간. **isAlwaysOpen과
  // 무관하다**: 상시모집이면서 9~10월만 이용 가능한 캠페인이 정상이다.
  // hasVisitPeriod는 폼 전용 파생 플래그다(DB 컬럼 아님).
  hasVisitPeriod: boolean;
  visitPeriodStartAt: string;
  visitPeriodEndAt: string;
  visitBlockedDates: string[];
  thumbnailUrl: string;
  detailImageUrls: string[]; // 배열 순서 = 상세 페이지 노출 순서 (DnD로 정렬)
  requiredKeywords: string[]; // 필수 삽입 키워드 (# 없이 저장, 띄어쓰기 보존)
  requiredHashtags: string[]; // 필수 삽입 해시태그 (# 없이 저장)
  // 원고료 금액. 문자열로 들고 있다가 payload에서 숫자/null로 바꾼다 —
  // number로 두면 빈 입력이 NaN이 되어 "미입력"과 구분이 안 된다.
  paidArticleFee: string;
  // 체험단·PRO의 「원고료 지급」 선택(지급/미지급). 저장되는 값이 아니라 금액 칸을
  // 여닫는 UI다 — 미지급이면 payload의 paidArticleFee가 null이 되고, 그 null이 곧
  // 미지급이다(paysManuscriptFee). 기자단은 늘 지급이라 이 값을 보지 않는다.
  paysFee: boolean;
  totalSpots: number;
  // 기준인원 — 신청 한 건이 고를 수 있는 인원 상한(성인+소아). totalSpots(모집 인원)와
  // 축이 다르다: 저건 몇 명을 뽑나, 이건 뽑힌 한 명이 몇 명까지 데려오나.
  // paidArticleFee와 같은 이유로 문자열이다 — number면 빈 입력이 NaN이 되어
  // "미입력"과 구분이 안 된다. 인원을 받지 않는 유형(기자단)에서는 payload에서 null.
  baseHeadcount: string;
  // 자사몰 링크 — 기준인원을 넘는 동행을 신청자가 직접 예약하는 주소.
  storeUrl: string;
  collectsApplicantTime: boolean;
  requiredSocials: SocialPlatform[];
  // 지도 표시 토글(테마 무관). 끄면 payload에서 mapQuery를 비운다.
  showMap: boolean;
  mapQuery: string;
  // 예약 담당자. '' = 미지정. 체험단·PRO에서만 셀렉트가 보이고, 다른 유형이면
  // payload에서 null이 된다.
  // 예약 담당자 셀렉트 값 — 담당자 id, RESERVATION_OPT_OUT_VALUE(예약 요청 안 함),
  // '' = 미지정.
  reservationManager: string;
  // 예약 현황 시트의 카테고리. '' = 미지정. 예약 담당자와 같은 규칙으로 보이고 저장된다.
  reservationSheetCategory: ReservationSheetCategory | '';
}

type BodyMap = Record<Locale, CampaignBodyDoc>;
type BodiesState = Record<CampaignBodyKey, BodyMap>;

// 브라우저에 임시 보관하는 폼 한 벌 — RHF 값 + useState로 들고 있는 나머지 전부.
// **여기 모양이 바뀌면 CAMPAIGN_DRAFT_VERSION을 올린다**(옛 초안은 조용히 폐기된다).
// 필드를 하나 더 늘렸는데 버전을 안 올리면, 옛 초안을 불러온 폼에 그 필드만 빈 값으로
// 들어간다.
interface CampaignFormDraft {
  values: FormValues;
  title: LocalizedText;
  intro: LocalizedText;
  businessName: LocalizedText;
  contentGuideSummary: LocalizedText;
  bodies: BodiesState;
  extraSchedules: ExtraScheduleRow[];
  extraSections: ExtraSectionRow[];
  extraApplicationFields: ExtraApplicationFieldRow[];
  extraConfirmationFields: ExtraApplicationFieldRow[];
}

const CAMPAIGN_DRAFT_VERSION = 3;

// 「2026-09-03 13:58」 — 보관 시각 표시용. 마운트 뒤에만 그려지므로 하이드레이션과
// 어긋날 일이 없다(로케일 서식을 쓰지 않는 이유도 같다 — 서버·클라이언트가 다를 수 있다).
const formatDraftTime = (at: number) => {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ko 탭에만 붙는 필수 표시.
const req = (l: Locale) => (l === 'ko' ? ' *' : '');

const asDoc = (v: unknown): CampaignBodyDoc => (v as CampaignBodyDoc | undefined) ?? [];

interface IdentityChange {
  label: string;
  from: string;
  to: string;
}

// 「이 캠페인을 다른 캠페인으로 교체하는 수정인가」를 가린다 — 업체·타이틀·유형·
// 도시·테마 중 하나라도 달라지면 그렇게 본다.
//
// 이 판별이 있는 이유: 2026-09-28에 신청 6건이 접수된 캠페인이 다른 업체의 캠페인
// 정보로 전면 수정됐다. 캠페인은 변경 이력을 보관하지 않아 서비스 내에서 복구할
// 수단이 없었고, 원본은 운영 DB 백업을 별도 프로젝트로 복원해서야 되찾았다. 게다가
// 기존 신청자는 신청한 적 없는 캠페인에 연결된 상태로 남는다.
//
// 문구 다듬기·기간 조정 같은 통상 수정은 걸리지 않아야 하므로 본문·날짜는 보지 않는다.
function identityChanges(
  initial: CampaignEdit,
  next: {
    campaignType: CampaignType;
    city: City;
    theme: Theme;
    titleKo: string;
    businessNameKo: string;
  },
): IdentityChange[] {
  const rows: IdentityChange[] = [];
  const push = (label: string, from: string, to: string) => {
    if (from.trim() !== to.trim()) rows.push({ label, from, to });
  };
  push('업체명', initial.businessNameKo, next.businessNameKo);
  push('타이틀', initial.titleKo, next.titleKo);
  push('유형', CAMPAIGN_TYPE_LABEL[initial.campaignType], CAMPAIGN_TYPE_LABEL[next.campaignType]);
  push('도시', CITY_LABEL[initial.city], CITY_LABEL[next.city]);
  push('테마', THEME_LABEL[initial.theme], THEME_LABEL[next.theme]);
  return rows;
}

export function CampaignForm({
  initial,
  mode = initial ? 'edit' : 'create',
  cancelHref = '/admin/campaigns',
  successHref = '/admin/campaigns',
  reservationManagers = [],
}: {
  initial?: CampaignEdit;
  // 예약 담당자 셀렉트 후보(어드민 「예약 담당자」 메뉴). 사용 안 함인 사람은 이 캠페인에
  // 이미 지정돼 있을 때만 보인다.
  reservationManagers?: ReservationManagerOption[];
  // 'edit' updates the initial campaign; 'create' submits a new one. Duplicate
  // = mode 'create' with `initial` provided (prefill the form, but insert a new
  // row instead of updating the source).
  mode?: 'create' | 'edit';
  cancelHref?: string;
  successHref?: string;
}) {
  const router = useRouter();
  const isEdit = mode === 'edit';
  const isDuplicate = mode === 'create' && !!initial;
  const [serverError, setServerError] = useState<string | null>(null);
  // 추가 질문 에러는 폼 하단 serverError만으로는 안 보인다 — 편집 창이 닫혀 있으면
  // 어느 질문이 문제인지 확인할 방법이 없다. 창 버튼에도 표시하려고 따로 들고 있다.
  const [extraApplicationError, setExtraApplicationError] = useState<string | null>(null);
  const [extraConfirmationError, setExtraConfirmationError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [deletePending, startDeleteTransition] = useTransition();
  const [closePending, startCloseTransition] = useTransition();

  // 신청이 달린 캠페인의 정체성을 바꾸는 저장을 붙잡아 두는 자리(identityChanges 참고).
  // 검증을 모두 통과한 뒤에만 채워지고, 되묻기에서 「그래도 저장」을 누르면 들고 있던
  // 값 그대로 다시 제출한다.
  const [repurpose, setRepurpose] = useState<{
    data: FormValues;
    changes: IdentityChange[];
  } | null>(null);

  // 마감/재개는 폼 저장과 별개로 **즉시 DB에 쓴다**(전용 액션). 그래서 서버가 돌려준
  // 값을 기다리지 않고 여기서 라벨이 바로 뒤집히도록 상태를 들고 있는다 — 복제(new
  // ?from=) 모드에서는 남의 상태를 물려받지 않게 undefined로 둔다.
  const [campaignStatus, setCampaignStatus] = useState(isDuplicate ? undefined : initial?.status);

  const onToggleClosed = (next: 'closed' | 'active') => {
    if (!initial) return;
    startCloseTransition(async () => {
      const result =
        next === 'closed'
          ? await closeCampaignAction(initial.id)
          : await reopenCampaignAction(initial.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setCampaignStatus(next);
      toast.success(
        next === 'closed' ? '캠페인을 마감했습니다.' : '캠페인 모집을 재개했습니다.',
        next === 'closed' ? { description: '목록에는 계속 노출되며, 신청만 막힙니다.' } : undefined,
      );
    });
  };

  // 되묻기는 아래 <AlertDialog>가 한다(목록의 일괄 삭제와 같은 방식) — 여기까지 왔으면
  // 이미 확인을 받은 상태다.
  const onDelete = () => {
    if (!initial) return;
    startDeleteTransition(async () => {
      const result = await deleteCampaignAction(initial.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('캠페인이 삭제되었습니다.');
      // 삭제된 캠페인의 초안은 되살릴 곳이 없다.
      discardDraft();
      setNavigatingAway(true);
      leaveGuard.leaveTo(successHref);
    });
  };

  // Localized text fields (per locale). Duplicates get a "(복사본)" suffix on
  // the ko title so the copy is easy to spot in the list before it's renamed.
  const [title, setTitle] = useState<LocalizedText>({
    ko: initial ? (isDuplicate ? `${initial.titleKo} (복사본)` : initial.titleKo) : '',
    en: initial?.titleEn ?? '',
    vi: initial?.titleVi ?? '',
  });
  const [intro, setIntro] = useState<LocalizedText>({
    ko: initial?.introKo ?? '',
    en: initial?.introEn ?? '',
    vi: initial?.introVi ?? '',
  });
  const [businessName, setBusinessName] = useState<LocalizedText>({
    ko: initial?.businessNameKo ?? 'Campaign Hub',
    en: initial?.businessNameEn ?? '',
    vi: initial?.businessNameVi ?? '',
  });

  // 콘텐츠 가이드 한 줄 요약 — 본문과 같은 성격의 산문이라 로케일별로 받는다.
  // 상세 페이지에서 콘텐츠 가이드 리치텍스트 바로 위에 한 줄로 얹힌다.
  const [contentGuideSummary, setContentGuideSummary] = useState<LocalizedText>({
    ko: initial?.contentGuideSummaryKo ?? '',
    en: initial?.contentGuideSummaryEn ?? '',
    vi: initial?.contentGuideSummaryVi ?? '',
  });

  // 관리자 정의 추가 필드. RHF가 아니라 useState인 이유는 이 폼의 분리 기준이
  // "로케일별 텍스트를 들고 있느냐"이기 때문이다(bodies와 같은 선례).
  // 프리필 id는 **결정적**이어야 한다 — crypto.randomUUID()를 여기서 부르면 SSR과
  // 하이드레이션이 다른 DOM id를 만들어 mismatch가 난다(신규 추가는 클릭 핸들러에서).
  const [extraSchedules, setExtraSchedules] = useState<ExtraScheduleRow[]>(() =>
    (initial?.extraSchedules ?? []).map((x, i) => ({
      ...toCampaignExtraScheduleInput(x),
      id: extraScheduleRowId(i),
    })),
  );
  const [extraSections, setExtraSections] = useState<ExtraSectionRow[]>(() =>
    (initial?.extraSections ?? []).map((x, i) => ({
      ...toCampaignExtraSectionInput(x),
      id: extraSectionRowId(i),
    })),
  );

  // 신청 폼 커스텀 정의. 표시 필드와 달리 **저장된 id를 그대로 쓴다** — 답변이 그 id로
  // 붙으므로 새로 발급하면 기존 답변과의 연결이 끊긴다(복제 시에도 유지되어야 한다:
  // 새 캠페인엔 답변이 아직 없으니 무해하고, id를 바꿀 이유가 없다).
  const [extraApplicationFields, setExtraApplicationFields] = useState<ExtraApplicationFieldRow[]>(
    () => (initial?.extraApplicationFields ?? []).map(toExtraApplicationFieldInput),
  );
  // 확정 시 받을 항목. 위와 같은 규약 — 저장된 id를 그대로 쓴다(답변이 그 id로 붙는다).
  const [extraConfirmationFields, setExtraConfirmationFields] = useState<
    ExtraApplicationFieldRow[]
  >(() => (initial?.extraConfirmationFields ?? []).map(toExtraApplicationFieldInput));

  const [bodies, setBodies] = useState<BodiesState>(() => {
    const existingNoticeKo = asDoc(initial?.noticeBodyKo);
    // 유의사항은 전 유형 공통 섹션이고 기본 문구만 유형별로 다르다(2026-08-13).
    // 이벤트는 공통 문구가 없어 빈 배열이 돌아온다.
    const noticeKo =
      existingNoticeKo.length > 0
        ? existingNoticeKo
        : initial
          ? createNoticeDefault(noticeDefaultItems(initial.campaignType))
          : [];
    return {
      requirementsBody: {
        ko: asDoc(initial?.requirementsBodyKo),
        en: asDoc(initial?.requirementsBodyEn),
        vi: asDoc(initial?.requirementsBodyVi),
      },
      benefitsBody: {
        ko: asDoc(initial?.benefitsBodyKo),
        en: asDoc(initial?.benefitsBodyEn),
        vi: asDoc(initial?.benefitsBodyVi),
      },
      contentGuideBody: {
        ko: asDoc(initial?.contentGuideBodyKo),
        en: asDoc(initial?.contentGuideBodyEn),
        vi: asDoc(initial?.contentGuideBodyVi),
      },
      linksBody: {
        ko: asDoc(initial?.linksBodyKo),
        en: asDoc(initial?.linksBodyEn),
        vi: asDoc(initial?.linksBodyVi),
      },
      noticeBody: {
        ko: noticeKo,
        en: asDoc(initial?.noticeBodyEn),
        vi: asDoc(initial?.noticeBodyVi),
      },
      visitReservationBody: {
        ko: asDoc(initial?.visitReservationBodyKo),
        en: asDoc(initial?.visitReservationBodyEn),
        vi: asDoc(initial?.visitReservationBodyVi),
      },
    };
  });

  const {
    register,
    handleSubmit,
    control,
    getValues,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<FormValues>({
    defaultValues: initial
      ? {
          campaignType: initial.campaignType,
          city: initial.city,
          theme: initial.theme,
          paidArticleKind: initial.paidArticleKind ?? '',
          isAlwaysOpen: initial.isAlwaysOpen,
          applicationStartAt: initial.applicationStartAt ?? '',
          applicationEndAt: initial.applicationEndAt ?? '',
          announceAt: initial.announceAt ?? '',
          hasVisitPeriod: !!initial.visitPeriodStartAt && !!initial.visitPeriodEndAt,
          visitPeriodStartAt: initial.visitPeriodStartAt ?? '',
          visitPeriodEndAt: initial.visitPeriodEndAt ?? '',
          visitBlockedDates: initial.visitBlockedDates,
          thumbnailUrl: initial.thumbnailUrl ?? '',
          detailImageUrls: initial.detailImageUrls,
          requiredKeywords: initial.requiredKeywords,
          requiredHashtags: initial.requiredHashtags,
          paidArticleFee: initial.paidArticleFee?.toString() ?? '',
          paysFee:
            allowsManuscriptFeeOption(initial.campaignType) && initial.paidArticleFee != null,
          totalSpots: initial.totalSpots,
          baseHeadcount: initial.baseHeadcount?.toString() ?? '',
          storeUrl: initial.storeUrl ?? '',
          collectsApplicantTime: initial.collectsApplicantTime,
          requiredSocials: initial.requiredSocials,
          showMap: initial.showMap,
          mapQuery: initial.mapQuery ?? '',
          reservationManager: initial.reservationOptOut
            ? RESERVATION_OPT_OUT_VALUE
            : (initial.reservationManagerId ?? ''),
          reservationSheetCategory: initial.reservationSheetCategory ?? '',
        }
      : {
          campaignType: '',
          city: '',
          theme: '',
          paidArticleKind: '',
          isAlwaysOpen: true,
          applicationStartAt: '',
          applicationEndAt: '',
          announceAt: '',
          hasVisitPeriod: false,
          visitPeriodStartAt: '',
          visitPeriodEndAt: '',
          visitBlockedDates: [],
          thumbnailUrl: '',
          detailImageUrls: [],
          requiredKeywords: [],
          requiredHashtags: [],
          paidArticleFee: '',
          // 새 캠페인의 원고료 지급 기본값은 미지급이다(2026-11-27 운영 요청).
          paysFee: false,
          totalSpots: 1,
          // 신규 캠페인의 기준인원은 가장 흔한 기준(숙소 2인 1실)으로 시작한다 —
          // 마이그레이션 백필도 같은 상수를 썼다.
          baseHeadcount: String(BASE_HEADCOUNT_DEFAULT),
          storeUrl: '',
          collectsApplicantTime: false,
          requiredSocials: ['blog'],
          showMap: false,
          mapQuery: '',
          reservationManager: '',
          reservationSheetCategory: '',
        },
  });

  const isAlwaysOpen = useWatch({ control, name: 'isAlwaysOpen' });
  const watchedCampaignType = useWatch({ control, name: 'campaignType' });
  const watchedShowMap = useWatch({ control, name: 'showMap' });
  const hasVisitPeriod = useWatch({ control, name: 'hasVisitPeriod' });
  const visitPeriodStartAt = useWatch({ control, name: 'visitPeriodStartAt' });
  const visitPeriodEndAt = useWatch({ control, name: 'visitPeriodEndAt' });
  const visitBlockedDates = useWatch({ control, name: 'visitBlockedDates' });
  // 신청 폼 미리보기가 기본 항목 구성을 그리는 데 쓴다. 테마도 필요하다 —
  // 숙소 체험단은 이용 희망일 라벨에 "(체크인 기준)"이 붙는다(visitDateLabelNote).
  const watchedCollectsApplicantTime = useWatch({ control, name: 'collectsApplicantTime' });
  const watchedRequiredSocials = useWatch({ control, name: 'requiredSocials' });
  const watchedTheme = useWatch({ control, name: 'theme' });
  const watchedPaidArticleKind = useWatch({ control, name: 'paidArticleKind' });
  const watchedReservationManager = useWatch({ control, name: 'reservationManager' });
  const watchedFee = useWatch({ control, name: 'paidArticleFee' });
  const watchedPaysFee = useWatch({ control, name: 'paysFee' });
  const watchedBaseHeadcount = useWatch({ control, name: 'baseHeadcount' });
  // 미리보기 셀렉트의 항목 수를 **타이핑 중인 값**이 정하므로 여기서 상한을 씌운다.
  // 저장은 validateBaseHeadcount가 막지만 미리보기는 저장 전에 그려진다 — 오타
  // "20000"이면 항목 2만 개로 탭이 멎고, "1e10"이면 Array.from이 RangeError를 던져
  // 편집 중이던 폼이 통째로 날아간다. 비었거나 숫자가 아니면 기본값으로 그린다.
  const previewBaseHeadcount = Math.min(
    Math.max(Math.floor(Number(watchedBaseHeadcount)) || BASE_HEADCOUNT_DEFAULT, 1),
    BASE_HEADCOUNT_MAX,
  );
  const watchedStoreUrl = useWatch({ control, name: 'storeUrl' });
  // 기준인원·자사몰 링크를 그릴지. 「기자단인가」가 아니라 「인원을 받는가」로 가른다 —
  // 신청 폼의 인원 칸과 같은 근거여야 두 화면이 갈라지지 않는다. 유형 미선택이면
  // 체험단 기준으로 그린다(미리보기가 쓰는 관례와 같다).
  const collectsHeadcountForType = applicationFieldConfig(
    watchedCampaignType === '' ? 'sponsorship' : watchedCampaignType,
  ).collectsHeadcount;
  // 입력한 금액을 그 자리에서 조립해 보여준다 — 상세 페이지·알림톡에 나갈 문구를
  // 저장 전에 확인할 수 있게. 금액이 아직 없으면 예시 금액으로 형태만 보여준다.
  const feePreview = formatPaidArticleFee(
    Number.isInteger(Number(watchedFee)) && Number(watchedFee) > 0 ? Number(watchedFee) : 350_000,
  );
  // ── 미저장 이탈 경고 ────────────────────────────────────────────────────
  // 이 폼은 값을 전부 state에 들고 있다가 제출 때 한 번에 저장한다. RHF 필드는
  // isDirty가 잡아 주지만 로케일 텍스트·본문·추가 필드는 useState라 잡히지 않으므로,
  // 첫 렌더의 스냅샷과 비교한다(원래 값으로 되돌리면 다시 "깨끗함"이 된다).
  //
  // BlockNote는 마운트만으로 onChange를 흘리지 않으므로 여기서 거짓 양성이 나지 않는다
  // — 사용자가 실제로 편집해야 bodies가 바뀐다.
  const localSnapshot = JSON.stringify({
    title,
    intro,
    businessName,
    contentGuideSummary,
    bodies,
    extraSchedules,
    extraSections,
    extraApplicationFields,
    extraConfirmationFields,
  });
  // 첫 렌더의 스냅샷을 한 번만 고정한다. useRef + 렌더 중 초기화는 "렌더 중 ref 접근"
  // 린트에 걸리므로 useState 지연 초기화를 쓴다(초기화 함수는 첫 렌더에 한 번만 돈다).
  const [baselineSnapshot] = useState(() => localSnapshot);
  // 저장·삭제에 성공하면 곧 다른 화면으로 옮겨 가므로 되묻지 않는다.
  const [navigatingAway, setNavigatingAway] = useState(false);
  const isDirtyNow = !navigatingAway && (isDirty || baselineSnapshot !== localSnapshot);
  // 링크 클릭·뒤로 가기는 훅이 가로채고, 코드로 이동하는 버튼([취소])은 requestLeave로
  // 감싼다. 되묻는 창은 이 폼이 그린다(아래 <UnsavedChangesPrompt>).
  const leaveGuard = useUnsavedChangesWarning(isDirtyNow, cancelHref);

  // ── 임시 보관 · 이전 작업 내용 불러오기 ─────────────────────────────────
  // 이탈 경고가 "잃기 전에 묻는" 쪽이고 이쪽은 "잃어도 되찾는" 쪽이다(useFormDraft).
  // 새 캠페인·복제·수정이 서로 다른 칸을 쓴다 — 복제는 원본 id를 끼워 빈 새 캠페인
  // 초안과 섞이지 않게 한다.
  const draftKey = isEdit
    ? `campaign:${initial!.id}`
    : isDuplicate
      ? `campaign:new:from:${initial!.id}`
      : 'campaign:new';
  // 초안이 어느 서버 값을 기준으로 만들어졌는지 남긴다 — 불러올 때 그 뒤로 캠페인이
  // 다른 곳에서 수정됐는지 알려 주기 위해서다. updatedAt 대신 초기값 자체를 지문으로
  // 쓴다(어차피 여기서 알고 싶은 것은 "화면에 깔린 값이 그때와 같은가"다).
  const [draftBaseline] = useState(() => `${baselineSnapshot}|${JSON.stringify(getValues())}`);
  const draft = useFormDraft<CampaignFormDraft>({
    key: draftKey,
    version: CAMPAIGN_DRAFT_VERSION,
    baseline: draftBaseline,
  });
  const { save: saveDraft, discard: discardDraft, available: availableDraft } = draft;

  // 로컬 state 부분만 ref에 담는다 — RHF 값은 uncontrolled라 getValues()로 그 자리에서
  // 읽는 게 언제나 최신이다.
  const draftLocalRef = useRef({
    title,
    intro,
    businessName,
    contentGuideSummary,
    bodies,
    extraSchedules,
    extraSections,
    extraApplicationFields,
    extraConfirmationFields,
  });
  useEffect(() => {
    draftLocalRef.current = {
      title,
      intro,
      businessName,
      contentGuideSummary,
      bodies,
      extraSchedules,
      extraSections,
      extraApplicationFields,
      extraConfirmationFields,
    };
  });

  const captureDraft = useCallback(
    (): CampaignFormDraft => ({ values: getValues(), ...draftLocalRef.current }),
    [getValues],
  );

  // 값이 바뀔 때마다 보관한다(실제 쓰기는 훅이 묶는다). 로컬 state는 localSnapshot이
  // 잡아 주지만 RHF 필드는 uncontrolled라 값이 바뀌어도 다시 그려지지 않으므로 폼
  // 전체를 구독해 변경을 끌어온다 — 구독형 watch(cb)를 쓰지 않는 이유는 그쪽이
  // 메모이즈할 수 없는 함수를 돌려줘 React Compiler가 이 컴포넌트 전체를 건너뛰기
  // 때문이다(그 대가로 RHF 필드 입력마다 폼이 다시 그려진다 — 이미 원고료·유형 등을
  // useWatch로 보고 있어 체감 차이는 없다).
  const watchedValues = useWatch({ control });
  const rhfSnapshot = JSON.stringify(watchedValues);
  useEffect(() => {
    if (!isDirtyNow) return;
    // 불러올지 버릴지 정하기 전에는 쓰지 않는다 — 여기서 덮으면 정작 불러오려던
    // 내용이 사라진다(그 사이 폼은 DraftRestorePrompt가 막고 있다).
    if (availableDraft) return;
    saveDraft(captureDraft());
  }, [availableDraft, captureDraft, isDirtyNow, localSnapshot, rhfSnapshot, saveDraft]);

  // 불러오면 BlockNote 에디터를 다시 만들어야 한다 — initialContent를 마운트 때 한 번만
  // 읽으므로 프롭만 갈아서는 화면이 바뀌지 않는다. 키에 이 값을 끼워 강제로 remount한다.
  const [restoreNonce, setRestoreNonce] = useState(0);

  const restoreDraft = () => {
    const stored = availableDraft;
    if (!stored) return;
    // keepDefaultValues: 기본값(서버 값)을 그대로 둬야 isDirty가 계속 "서버와 다르다"를
    // 가리킨다. reset이 기본값을 갈아 버리면 불러온 직후 폼이 "깨끗함"이 되어 이탈
    // 경고와 임시 보관이 함께 꺼진다.
    reset(stored.data.values, { keepDefaultValues: true });
    setTitle(stored.data.title);
    setIntro(stored.data.intro);
    setBusinessName(stored.data.businessName);
    setContentGuideSummary(stored.data.contentGuideSummary);
    setBodies(stored.data.bodies);
    setExtraSchedules(stored.data.extraSchedules);
    setExtraSections(stored.data.extraSections);
    setExtraApplicationFields(stored.data.extraApplicationFields);
    setExtraConfirmationFields(stored.data.extraConfirmationFields);
    setRestoreNonce((n) => n + 1);
    // 창을 닫는다. 보관본은 남겨 둔다 — 여기서 지우면 불러온 직후 새로고침에 또 잃는다.
    draft.dismiss();
    toast.success('이전에 작성하던 내용을 불러왔습니다.');
  };

  const bodySections =
    watchedCampaignType === '' ? [] : getCampaignBodySections(watchedCampaignType as CampaignType);

  // confirmed=true는 되묻기를 이미 통과했다는 뜻이다. RHF의 handleSubmit은 두 번째
  // 인자로 이벤트를 넘기므로, <form>에서는 한 겹 감싸 이 자리를 비워 둔다.
  const onSubmit = (data: FormValues, confirmed = false) => {
    if (!data.campaignType || !data.city || !data.theme) {
      setServerError('유형 · 도시 · 테마를 모두 선택해주세요.');
      return;
    }
    if (!title.ko.trim() || !intro.ko.trim() || !businessName.ko.trim()) {
      setServerError('한국어 타이틀 · 소개 · 업체명은 필수입니다.');
      return;
    }
    if (isPaidArticle(data.campaignType) && !data.paidArticleKind) {
      setServerError('기자단 종류를 선택해주세요.');
      return;
    }
    // 새 체험단·PRO 캠페인은 등록할 때 예약 담당자를 고른다(서버도 같은 규칙).
    // 수정은 미지정으로 둘 수 있다 — 기존 캠페인은 운영팀이 차례로 지정한다.
    if (!isEdit && isReservationCampaignType(data.campaignType) && !data.reservationManager) {
      setServerError('예약 담당자를 선택해주세요.');
      return;
    }
    if (!isEdit && isReservationCampaignType(data.campaignType) && !data.reservationSheetCategory) {
      setServerError('시트 카테고리를 선택해주세요.');
      return;
    }
    // 금액은 선정 알림톡 문구(`원고료 : #{원고료금액}원`)에 그대로 들어가므로
    // 비어 있으면 안 된다. 서버도 같은 규칙을 다시 검사한다.
    const feeValue = data.paidArticleFee.trim() === '' ? null : Number(data.paidArticleFee);
    // 체험단·PRO는 「지급」을 골랐을 때만 필수다 — 지급을 고르고 금액을 비우면 서버에는
    // null(= 미지급)로 가 버리므로 여기서 막는다.
    const sendsFee =
      isPaidArticle(data.campaignType) ||
      (allowsManuscriptFeeOption(data.campaignType) && data.paysFee);
    if (sendsFee) {
      if (feeValue === null || !Number.isInteger(feeValue) || feeValue <= 0) {
        setServerError('원고료 금액을 1원 이상의 정수로 입력해주세요.');
        return;
      }
    }
    // 기준인원·자사몰 링크 — 인원을 받는 유형에서만 필수다. 게이트는 「기자단인가」가
    // 아니라 「인원을 받는가」다(신청 폼의 인원 칸과 같은 근거).
    const { collectsHeadcount } = applicationFieldConfig(data.campaignType);
    // 서버(validateForm)가 같은 함수로 재검증한다 — 여기서도 그 함수를 그대로 불러
    // 두 자리의 문구가 갈리지 않게 한다.
    const baseHeadcountValue = collectsHeadcount
      ? data.baseHeadcount.trim() === ''
        ? null
        : Number(data.baseHeadcount)
      : null;
    const storeUrlValue = collectsHeadcount ? data.storeUrl.trim() || null : null;
    const baseHeadcountError = validateBaseHeadcount(data.campaignType, baseHeadcountValue);
    if (baseHeadcountError) {
      setServerError(baseHeadcountError);
      return;
    }
    const storeUrlError = validateStoreUrl(data.campaignType, storeUrlValue);
    if (storeUrlError) {
      setServerError(storeUrlError);
      return;
    }
    // 이용 가능 기간 — 토글이 꺼져 있으면 아무것도 저장하지 않으므로 검사하지 않는다.
    // 서버(validateForm)가 같은 함수로 재검증한다.
    if (data.hasVisitPeriod) {
      const visitWindowError = validateVisitWindow({
        startAt: data.visitPeriodStartAt || undefined,
        endAt: data.visitPeriodEndAt || undefined,
        blockedDates: data.visitBlockedDates,
      });
      if (visitWindowError) {
        setServerError(visitWindowError);
        return;
      }
    }
    // 추가 필드 — RHF rules를 쓸 수 없다(RHF 필드가 아님). 로컬라이즈드 필드가 이미
    // 취하는 방식대로 여기서 수동 검증하고 서버가 같은 함수로 재검증한다.
    // id는 검증 대상이 아니라 그대로 넘겨도 무해하다(초과 속성은 무시된다).
    const extraScheduleError = validateCampaignExtraSchedules(extraSchedules);
    if (extraScheduleError) {
      setServerError(extraScheduleError);
      return;
    }
    const extraSectionError = validateCampaignExtraSections(extraSections);
    if (extraSectionError) {
      setServerError(extraSectionError);
      return;
    }
    // 「추가」만 누르고 아무것도 안 채운 행은 조용히 버린다 — 서버(validateForm)도 같은
    // 필터를 쓴다. 여기서 거르지 않으면 클라이언트만 막고 서버는 통과시키는 불일치가
    // 생긴다. **일부만** 채운 행(설명만 쓰고 라벨은 비운 경우)은 걸러지지 않고 아래
    // 검증이 에러로 돌려보낸다 — 조용히 버리면 입력한 게 사라진 것처럼 보인다.
    const extraApplicationError = validateExtraApplicationFields(
      extraApplicationFields.filter((r) => !isExtraApplicationFieldBlank(r)),
    );
    setExtraApplicationError(extraApplicationError);
    if (extraApplicationError) {
      setServerError(extraApplicationError);
      return;
    }
    // 창이 닫혀 있어도 사유가 보이도록 다이얼로그와 폼 하단 **양쪽에** 남긴다.
    const confirmationError = validateExtraApplicationFields(
      extraConfirmationFields.filter((r) => !isExtraApplicationFieldBlank(r)),
      { noun: CONFIRMATION_FIELD_NOUN, max: EXTRA_CONFIRMATION_FIELD_MAX },
    );
    setExtraConfirmationError(confirmationError);
    if (confirmationError) {
      setServerError(confirmationError);
      return;
    }
    setServerError(null);
    // 되묻기는 검증을 다 통과한 뒤에 세운다 — 입력 오류로 어차피 못 나가는 저장에까지
    // 경고창을 띄우면 경고가 값싸 보인다.
    if (isEdit && initial && initial.applicationCount > 0 && !confirmed) {
      const changes = identityChanges(initial, {
        campaignType: data.campaignType as CampaignType,
        city: data.city as City,
        theme: data.theme as Theme,
        titleKo: title.ko,
        businessNameKo: businessName.ko,
      });
      if (changes.length > 0) {
        setRepurpose({ data, changes });
        return;
      }
    }
    startTransition(async () => {
      const payload = {
        title,
        intro,
        businessName,
        campaignType: data.campaignType as CampaignType,
        city: data.city as City,
        theme: data.theme as Theme,
        // 기자단이 아니면 무조건 null — 유형을 바꿔도 값이 남지 않게 한다.
        paidArticleKind: isPaidArticle(data.campaignType as CampaignType)
          ? data.paidArticleKind || null
          : null,
        isAlwaysOpen: data.isAlwaysOpen,
        applicationStartAt: data.isAlwaysOpen ? undefined : data.applicationStartAt,
        applicationEndAt: data.isAlwaysOpen ? undefined : data.applicationEndAt,
        announceAt: data.isAlwaysOpen ? undefined : data.announceAt,
        // 상시모집이거나 토글을 끄면 저장하지 않는다. 폼 state의 값은 남겨 두므로
        // 같은 화면에서 다시 켜면 입력이 돌아온다.
        // 이용 가능 기간은 isAlwaysOpen을 보지 않는다 — 상시모집이면서 특정 기간만
        // 이용 가능한 캠페인이 정상이다. 토글을 끄면 불가 날짜도 함께 비운다
        // (기간 없이 불가일만 남으면 서버가 거절한다).
        visitPeriodStartAt: data.hasVisitPeriod ? data.visitPeriodStartAt : undefined,
        visitPeriodEndAt: data.hasVisitPeriod ? data.visitPeriodEndAt : undefined,
        visitBlockedDates: data.hasVisitPeriod ? data.visitBlockedDates : [],
        thumbnailUrl: data.thumbnailUrl || undefined,
        detailImageUrls: data.detailImageUrls,
        requiredKeywords: data.requiredKeywords,
        requiredHashtags: data.requiredHashtags,
        // 기자단, 또는 원고료 지급을 고른 체험단·PRO만 값을 보낸다. 그 밖(이벤트·미지급)은
        // 무조건 null — 유형이나 선택을 바꿔도 옛 금액이 남지 않게 한다.
        paidArticleFee: sendsFee ? feeValue : null,
        contentGuideSummary,
        totalSpots: Number(data.totalSpots),
        // 인원을 받지 않는 유형(기자단)이면 무조건 null — paidArticleFee와 같은 규약으로
        // 유형을 바꿔도 옛 값이 남지 않게 한다. 위에서 이미 같은 기준으로 계산했다.
        baseHeadcount: baseHeadcountValue,
        storeUrl: storeUrlValue,
        // 기자단은 업장을 방문하지 않으므로 이용 시간을 받지 않는다 — 유형을 바꿔도
        // 값이 남지 않게 여기서 못박는다(서버도 같은 규칙을 재검증).
        collectsApplicantTime: isPaidArticle(data.campaignType as CampaignType)
          ? false
          : data.collectsApplicantTime,
        requiredSocials: data.requiredSocials,
        // 지도를 끄면 Place ID는 저장하지 않는다(액션에서 null로 떨어진다).
        // 폼 state의 값은 유지되므로 다시 켜면 그대로 돌아온다.
        showMap: data.showMap,
        mapQuery: data.showMap ? data.mapQuery : '',
        // 예약 요청 대상 유형이 아니면 무조건 null — 유형을 바꿔도 값이 남지 않게 한다.
        // 예약 요청 대상 유형이 아니면 무조건 비운다 — 유형을 바꿔도 값이 남지 않게 한다.
        ...(isReservationCampaignType(data.campaignType as CampaignType)
          ? {
              reservationManagerId:
                data.reservationManager && data.reservationManager !== RESERVATION_OPT_OUT_VALUE
                  ? data.reservationManager
                  : null,
              reservationOptOut: data.reservationManager === RESERVATION_OPT_OUT_VALUE,
            }
          : { reservationManagerId: null, reservationOptOut: false }),
        reservationSheetCategory: isReservationCampaignType(data.campaignType as CampaignType)
          ? data.reservationSheetCategory || null
          : null,
        // id는 폼이 DnD 정렬 키로 쓰려고 붙인 값이라 저장하지 않는다 — 배열 순서가
        // 곧 노출 순서이므로 서버가 식별자를 쓸 일이 없다.
        extraSchedules: extraSchedules.map(({ id: _id, ...row }) => row),
        extraSections: extraSections.map(({ id: _id, ...row }) => row),
        // 표시 필드와 달리 id를 그대로 보낸다 — 답변이 이 id로 붙는다.
        extraApplicationFields,
        extraConfirmationFields,
        requirementsBody: bodies.requirementsBody,
        benefitsBody: bodies.benefitsBody,
        contentGuideBody: bodies.contentGuideBody,
        linksBody: bodies.linksBody,
        noticeBody: bodies.noticeBody,
        visitReservationBody: bodies.visitReservationBody,
      };
      const result = isEdit
        ? await updateCampaignAction({ ...payload, id: initial!.id })
        : await createCampaignAction(payload);
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      toast.success(isEdit ? '캠페인이 수정되었습니다.' : '새 캠페인이 생성되었습니다.');
      // 저장은 됐지만 관리자가 알아야 하는 것 — 이용 가능 기간을 좁혀 기존 신청건이
      // 밖으로 밀려난 경우. 곧 화면을 옮기므로 오래 띄운다.
      if (result.warning) toast.warning(result.warning, { duration: 10_000 });
      // 서버에 들어갔으니 임시 보관본은 쓸모가 없다 — 예약된 쓰기까지 취소한다.
      discardDraft();
      setNavigatingAway(true);
      leaveGuard.leaveTo(successHref);
      router.refresh();
    });
  };

  return (
    <form onSubmit={handleSubmit((d) => onSubmit(d))} className="space-y-6">
      {/* 헤더 액션 — 페이지 제목 바로 아래 우측. 신청 폼 편집은 캠페인 본문 입력과
          성격이 달라(신청자가 보는 화면을 손대는 일) 폼 흐름에 섞지 않고 여기서 연다.
          값은 이 폼의 state에 있고 캠페인 저장 시 함께 나간다. */}
      <div className="flex justify-end gap-2">
        <CampaignApplicationFormDialog
          value={extraApplicationFields}
          onChange={setExtraApplicationFields}
          campaignId={initial?.id ?? ''}
          error={extraApplicationError}
          campaignType={watchedCampaignType}
          theme={watchedTheme}
          collectsApplicantTime={watchedCollectsApplicantTime}
          requiredSocials={watchedRequiredSocials}
          // 인원 셀렉트 범위와 「추가인원 예약하러가기」도 편집 중인 값을 그대로 본다 —
          // 저장 후에야 반영되면 미리보기가 거짓말을 한다(visitWindow와 같은 취지).
          // 아직 비어 있으면 기본값으로 그려 셀렉트가 빈 채로 보이지 않게 한다.
          baseHeadcount={previewBaseHeadcount}
          storeUrl={watchedStoreUrl}
          // 미리보기 달력이 편집 중인 제약을 그대로 반영한다 — 토글이 꺼져 있으면
          // 저장될 값과 같이 빈 창으로 넘긴다.
          visitWindow={
            hasVisitPeriod
              ? {
                  startAt: visitPeriodStartAt || undefined,
                  endAt: visitPeriodEndAt || undefined,
                  blockedDates: visitBlockedDates,
                }
              : UNRESTRICTED_VISIT_WINDOW
          }
          disabled={pending}
        />
        <CampaignConfirmationFormDialog
          value={extraConfirmationFields}
          onChange={setExtraConfirmationFields}
          error={extraConfirmationError}
          campaignType={watchedCampaignType}
          disabled={pending}
        />
      </div>

      {/* 신청이 접수된 캠페인이라는 사실을 저장 버튼을 누르기 전에 알린다. 확인 창은
          저장 시점에 한 번 더 하지만, 그때는 이미 폼을 다 고쳐 놓은 뒤라 늦다. */}
      {isEdit && initial && initial.applicationCount > 0 && (
        <div className="bg-muted/40 rounded-md border border-dashed p-3 text-sm">
          <p>
            이 캠페인에 신청 내역이 <strong>{initial.applicationCount}건</strong>이 있습니다.
            업체·유형·지역을 수정하면 기존 신청자가 혼동할 수 있습니다. 원래 내용은 되돌릴 수
            없습니다.
          </p>
          <p className="text-muted-foreground mt-1">
            다른 업체의 새 캠페인을 만드는 것이라면{' '}
            <Link
              href={`/admin/campaigns/new?from=${initial.id}`}
              className="underline underline-offset-2"
            >
              이 캠페인을 복제
            </Link>
            해서 시작하세요.
          </p>
        </div>
      )}

      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="campaignType">유형 *</Label>
            <Controller
              name="campaignType"
              control={control}
              rules={{ required: true }}
              render={({ field }) => (
                <Select
                  onValueChange={(v) => {
                    field.onChange(v);
                    // 유형 변경 시 현재 테마가 새 유형에 허용되지 않으면 비운다
                    // (예: 체험단+쇼핑 → 이벤트로 바꾸면 쇼핑은 이벤트 비허용).
                    const currentTheme = getValues('theme');
                    if (
                      currentTheme &&
                      !isThemeAllowedForCampaignType(v as CampaignType, currentTheme as Theme)
                    ) {
                      setValue('theme', '');
                    }
                    // 유의사항 기본 문구는 유형마다 다르다(체험단 6개 / 기자단 4개 /
                    // 이벤트 1개). 아직 손대지 않은 상태(ko가 비어 있음)에서만
                    // 갈아 끼운다 — 관리자가 쓴 내용을 유형 변경으로 날리지 않는다.
                    if (bodies.noticeBody.ko.length === 0) {
                      setBodies((prev) => ({
                        ...prev,
                        noticeBody: {
                          ...prev.noticeBody,
                          ko: createNoticeDefault(noticeDefaultItems(v as CampaignType)),
                        },
                      }));
                    }
                    // 기자단에서 다른 유형으로 옮기면 종류를 비운다 — 남겨두면
                    // 체험단 캠페인에 기자단 종류가 붙은 채로 저장된다.
                    if (!isPaidArticle(v as CampaignType)) {
                      setValue('paidArticleKind', '');
                    }
                  }}
                  value={field.value || undefined}
                >
                  <SelectTrigger id="campaignType">
                    <SelectValue placeholder="유형 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {CAMPAIGN_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {CAMPAIGN_TYPE_LABEL[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="city">도시 *</Label>
            <Controller
              name="city"
              control={control}
              rules={{ required: true }}
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value || undefined}>
                  <SelectTrigger id="city">
                    <SelectValue placeholder="도시 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {CITIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {CITY_LABEL[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="theme">테마 *</Label>
            <Controller
              name="theme"
              control={control}
              rules={{ required: true }}
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value || undefined}>
                  <SelectTrigger id="theme">
                    <SelectValue placeholder="테마 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {/* 쇼핑 등 유형 제한 테마는 선택된 유형에서만 노출. 유형 미선택
                        시엔 전체를 보여주고, 제출 시 서버가 정합성을 재검증한다. */}
                    {(watchedCampaignType
                      ? themesForCampaignType(watchedCampaignType as CampaignType)
                      : THEMES
                    ).map((t) => (
                      <SelectItem key={t} value={t}>
                        {THEME_LABEL[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
        </div>

        {/* 기자단 종류 — 3열 그리드 안에 4번째로 끼우면 열이 어긋나므로 아래 줄에
            따로 둔다. 두 종류의 차이가 "리턴 제출 시 무엇을 받는가"라 라벨만으로는
            구분이 안 돼 선택 후 보조 설명을 함께 보여준다. */}
        {isPaidArticle(watchedCampaignType as CampaignType) && (
          <div className="space-y-2 sm:max-w-xs">
            <Label htmlFor="paidArticleKind">기자단 종류 *</Label>
            <Controller
              name="paidArticleKind"
              control={control}
              rules={{ required: true }}
              render={({ field }) => (
                <Select onValueChange={field.onChange} value={field.value || undefined}>
                  <SelectTrigger id="paidArticleKind">
                    <SelectValue placeholder="기자단 종류 선택" />
                  </SelectTrigger>
                  <SelectContent>
                    {PAID_ARTICLE_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {PAID_ARTICLE_KIND_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {watchedPaidArticleKind && (
              <p className="text-muted-foreground text-xs">
                {PAID_ARTICLE_KIND_HINT[watchedPaidArticleKind]}
              </p>
            )}
          </div>
        )}

        {/* 기자단 원고료 금액 — 체험단·PRO의 「원고료 지급」 금액 칸과 같은 자리(유형 선택
            바로 아래)에 둔다(2026-11-30 운영 요청). 예전에는 언어 탭 안 「원고료」 섹션
            위에 있어 두 유형의 입력 위치가 달랐고, 언어 무관 단일 값인데 탭마다 같은 칸이
            반복됐다. 표시 위치(상세 원고료 섹션 맨 위)는 그대로다. */}
        {isPaidArticle(watchedCampaignType as CampaignType) && (
          <Controller
            name="paidArticleFee"
            control={control}
            render={({ field }) => (
              <FeeAmountField
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                hint={
                  <>
                    상세 페이지 원고료 섹션 맨 위에 「{feePreview}」 형태로 표시되고, 선정 안내
                    알림톡의 원고료 금액 자리에 들어갑니다.
                  </>
                }
              />
            )}
          />
        )}

        {/* 원고료 지급 — 체험단·PRO만(2026-11-27 운영 요청). 체험 혜택에 원고료를 더 주는
            캠페인이다. 지급을 고르면 리턴 제출 때 정산 서류 3종을 받고, 검수 승인 뒤
            「지급 완료」 단계가 붙고, 스폰서 배너가 원고료 문구로 바뀐다. 참여 흐름
            (확정·체험 진행)은 그대로다. 지원자가 있는 캠페인에서도 바꿀 수 있고, 바꾼
            뒤 제출되는 리턴부터 적용된다. 기자단 종류와 같은 이유로 3열 그리드 밖에 둔다. */}
        {allowsManuscriptFeeOption(watchedCampaignType as CampaignType) && (
          <div className="space-y-2">
            <Label>원고료 지급 *</Label>
            <Controller
              name="paysFee"
              control={control}
              render={({ field }) => (
                <RadioGroup
                  className="flex gap-6"
                  value={field.value ? 'paid' : 'unpaid'}
                  onValueChange={(v) => field.onChange(v === 'paid')}
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem id="paysFee-unpaid" value="unpaid" />
                    <Label htmlFor="paysFee-unpaid" className="font-normal">
                      미지급
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem id="paysFee-paid" value="paid" />
                    <Label htmlFor="paysFee-paid" className="font-normal">
                      지급
                    </Label>
                  </div>
                </RadioGroup>
              )}
            />
            {watchedPaysFee && (
              <Controller
                name="paidArticleFee"
                control={control}
                render={({ field }) => (
                  <FeeAmountField
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    hint={
                      <>
                        목록 카드에 「원고료」 라벨이 붙고, 상세 페이지 제공 내역 위에 「원고료{' '}
                        {feePreview}」 형태로 표시됩니다. 리턴 제출 때 정산
                        서류(개인정보활용동의서·신분증 사본·통장 사본)를 받고, 검수 승인 뒤 지급
                        완료 처리 단계가 생깁니다.
                      </>
                    }
                  />
                )}
              />
            )}
          </div>
        )}

        {/* 예약 담당자·시트 카테고리 — 참여 확정 건을 [검수 완료]하면 Lark 운영방
            예약 요청 카드가 담당자를 멘션하고, 예약 현황 시트에 이 카테고리로 한 줄이
            올라간다. 체험단·PRO만(기자단·이벤트는 범위 밖). 기자단 종류와 같은 이유로
            3열 그리드 밖 아래 줄에 둔다. */}
        {isReservationCampaignType(watchedCampaignType as CampaignType) && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="reservationManager">예약 담당자{isEdit ? '' : ' *'}</Label>
              <Controller
                name="reservationManager"
                control={control}
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value || undefined}>
                    <SelectTrigger id="reservationManager">
                      <SelectValue placeholder="미지정" />
                    </SelectTrigger>
                    <SelectContent>
                      {reservationManagers
                        .filter(
                          (m) =>
                            m.active ||
                            (initial?.reservationManagerId === m.id && !initial.reservationOptOut),
                        )
                        .map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name}
                            {m.area && (
                              <span className="text-muted-foreground ml-1 text-xs">({m.area})</span>
                            )}
                            {!m.active && (
                              <span className="text-muted-foreground ml-1 text-xs">
                                · 사용 안 함
                              </span>
                            )}
                          </SelectItem>
                        ))}
                      <SelectItem value={RESERVATION_OPT_OUT_VALUE}>
                        {RESERVATION_OPT_OUT_LABEL}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
              <p className="text-muted-foreground text-xs">
                {watchedReservationManager === RESERVATION_OPT_OUT_VALUE
                  ? '참여 확정 건을 [검수 완료]하면 예약 현황 시트에만 기록하고, 예약 요청 메시지는 보내지 않습니다.'
                  : watchedReservationManager
                    ? '참여 확정 건을 [검수 완료]하면 라크 운영방에 이 담당자를 멘션해 예약 요청이 나갑니다.'
                    : '미지정이면 [검수 완료]를 눌러도 예약 요청이 나가지 않고 「예약 담당자 미지정」으로 표시됩니다.'}
              </p>
              {!reservationManagers.some((m) => m.active) && (
                <p className="text-xs text-amber-700">
                  등록된 예약 담당자가 없습니다. 어드민 「예약 담당자」 메뉴에서 먼저 등록해 주세요.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="reservationSheetCategory">시트 카테고리{isEdit ? '' : ' *'}</Label>
              <Controller
                name="reservationSheetCategory"
                control={control}
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value || undefined}>
                    <SelectTrigger id="reservationSheetCategory">
                      <SelectValue placeholder="미지정" />
                    </SelectTrigger>
                    <SelectContent>
                      {RESERVATION_SHEET_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {RESERVATION_SHEET_CATEGORY_LABEL[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <p className="text-muted-foreground text-xs">
                예약 현황 시트(협찬_캠페인허브)의 「카테고리」 칸에 들어갑니다. [검수 완료] 창에서
                건별로 바꿀 수 있습니다.
              </p>
            </div>
          </div>
        )}

        {/* 모집 마감 — 바로 아래 모집 기간 박스에 얹히는 한 줄. "언제까지 받나" 옆에
            "지금 그만 받는다"가 있어야 둘을 견줘 고를 수 있다(종료일이 지났거나 고를 날짜가
            없는 캠페인은 재개해도 다시 마감으로 잡히므로 실제로 같이 만져야 한다). 테두리 박스를
            두지 않는 이유는 아래 기간 박스와 겹쳐 상자 속 상자처럼 보이기 때문이다.
            승인 대기·거절 상태에는 마감할 모집이 없으므로 그리지 않는다.
            저장 버튼과 달리 이 액션은 폼 내용과 무관하게 **즉시 DB에 쓴다**. */}
        {isEdit && (campaignStatus === 'active' || campaignStatus === 'closed') && (
          <div className="flex items-center justify-end gap-3">
            <p className="text-muted-foreground text-xs">
              {campaignStatus === 'active'
                ? '마감해도 목록에는 계속 노출되고 신청만 막힙니다.'
                : '마감 상태 — 종료일이 지났거나 이용 가능 기간에 신청 가능한 날짜가 없다면 재개해도 계속 마감으로 보입니다.'}
            </p>
            {campaignStatus === 'active' ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  {/* hover 모션은 상단 헤더 액션(신청 폼 편집·확정 정보 편집)과 같은
                      수준으로 둔다 — Button cva의 transition-all + variant hover 색상이
                      전부다. scale·shadow로 튀어나오게 했더니 같은 화면의 다른 버튼들과
                      어긋나 이 버튼만 도드라졌다. */}
                  <Button
                    variant="secondary"
                    size="sm"
                    className="shrink-0"
                    disabled={closePending}
                  >
                    {closePending ? '마감 중…' : '캠페인 마감'}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>이 캠페인을 마감하시겠습니까?</AlertDialogTitle>
                    <AlertDialogDescription>
                      「{initial?.titleKo}」의 모집이 즉시 중단됩니다.
                      <br />
                      목록에서 사라지지는 않으며, 언제든 모집을 재개할 수 있습니다.
                      <br />
                      수정 사항은 반영되지 않습니다. 수정 사항이 있는 경우 먼저 저장해주세요.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>취소</AlertDialogCancel>
                    <AlertDialogAction onClick={() => onToggleClosed('closed')}>
                      마감하기
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : (
              // 같은 자리에서 토글되는 짝이라 마감 버튼과 모션을 맞춘다 — 한쪽만
              // 움직이면 상태가 뒤집힐 때 버튼이 바뀐 것처럼 읽힌다.
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={closePending}
                onClick={() => onToggleClosed('active')}
              >
                {closePending ? '재개 중…' : '모집 재개'}
              </Button>
            )}
          </div>
        )}

        <div className="border-border space-y-3 rounded-md border p-4">
          <Controller
            name="isAlwaysOpen"
            control={control}
            render={({ field }) => (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="isAlwaysOpen"
                  checked={field.value}
                  onCheckedChange={(v) => field.onChange(!!v)}
                />
                <Label htmlFor="isAlwaysOpen" className="cursor-pointer">
                  상시모집 (기간 미설정)
                </Label>
              </div>
            )}
          />
          <p className="text-muted-foreground text-xs">
            체크 시 신청기간 · 발표일 · 콘텐츠 등록기간이 모두 비워지고, 상세 페이지에는 “콘텐츠
            가이드 본문 참고”로 노출됩니다.
          </p>

          <div
            aria-hidden={isAlwaysOpen}
            className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
              isAlwaysOpen ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'
            }`}
          >
            <div className="overflow-hidden">
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="applicationStartAt">신청 시작일 *</Label>
                    <Controller
                      name="applicationStartAt"
                      control={control}
                      render={({ field }) => (
                        <DatePicker
                          id="applicationStartAt"
                          value={field.value}
                          onChange={field.onChange}
                          disabled={isAlwaysOpen}
                          placeholder="신청 시작일 선택"
                        />
                      )}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="applicationEndAt">신청 종료일 *</Label>
                    <Controller
                      name="applicationEndAt"
                      control={control}
                      render={({ field }) => (
                        <DatePicker
                          id="applicationEndAt"
                          value={field.value}
                          onChange={field.onChange}
                          disabled={isAlwaysOpen}
                          placeholder="신청 종료일 선택"
                        />
                      )}
                    />
                  </div>
                </div>
                <div className="space-y-2 sm:w-1/2 sm:pr-2">
                  <Label htmlFor="announceAt">선정자 발표일 *</Label>
                  <Controller
                    name="announceAt"
                    control={control}
                    render={({ field }) => (
                      <DatePicker
                        id="announceAt"
                        value={field.value}
                        onChange={field.onChange}
                        disabled={isAlwaysOpen}
                        placeholder="선정자 발표일 선택"
                      />
                    )}
                  />
                </div>
                {/* 콘텐츠 등록기간 입력은 없앴다 — 리턴 마감은 캠페인이 아니라
                    지원 건의 진행에서 나온다(체험단은 리턴 대기 전환일, 기자단은 발행
                    가능일 기준 10일, contentDueAtFor). 관리자가 기간을 적어 둬도 실제
                    마감과 어긋날 뿐이라 입력 자리를 두지 않는다. 개별 건의 기한 조정은
                    지원자 상세의 「마감일 변경」이 맡는다. */}
              </div>
            </div>
          </div>

          {/* 모집 인원과 기준인원은 **축이 다르다** — 저건 몇 명을 뽑나, 이건 뽑힌 한
              명이 몇 명까지 데려오나. 한 줄에 나란히 둬서 둘을 섞어 읽지 않게 한다. */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="totalSpots">모집 인원(선정 인원) *</Label>
              <Input
                id="totalSpots"
                type="number"
                min="1"
                {...register('totalSpots', {
                  required: '모집 인원을 입력해주세요',
                  min: { value: 1, message: '1명 이상이어야 합니다' },
                  valueAsNumber: true,
                })}
                placeholder="10"
              />
              {/* 옆 칸의 기준인원과 둘 다 "인원"이라 뜻이 섞인다 — 이쪽은 몇 **건**을
                  뽑나, 저쪽은 뽑힌 한 건이 몇 **명**까지 데려오나. 세는 대상을 라벨과
                  도움말에 적어 둔다. */}
              <p className="text-muted-foreground text-xs">
                선정할 인플루언서 수입니다. 실제 이용 인원은 기준인원만큼 늘어납니다.
              </p>
              {errors.totalSpots && (
                <p className="text-destructive text-sm">{errors.totalSpots.message}</p>
              )}
            </div>

            {/* 기자단은 인원을 받지 않으므로 기준인원도 없다 — 이용 시간 체크박스와
                같은 규약으로 입력을 감추고 payload·서버가 null로 못박는다. */}
            {collectsHeadcountForType && (
              <div className="space-y-2">
                <Label htmlFor="baseHeadcount">기준인원 *</Label>
                <Input
                  id="baseHeadcount"
                  type="number"
                  min="1"
                  max={BASE_HEADCOUNT_MAX}
                  {...register('baseHeadcount')}
                  placeholder={String(BASE_HEADCOUNT_DEFAULT)}
                />
                <p className="text-muted-foreground text-xs">
                  신청 1건이 선택할 수 있는 최대 인원(성인+소아)입니다. 초과 인원은 아래 자사몰
                  링크에서 직접 예약합니다.
                </p>
              </div>
            )}
          </div>

          {collectsHeadcountForType && (
            <div className="space-y-2">
              <Label htmlFor="storeUrl">자사몰 링크 (선택)</Label>
              <Input
                id="storeUrl"
                type="url"
                {...register('storeUrl')}
                placeholder="https://store.example.com/"
              />
              <p className="text-muted-foreground text-xs">
                신청 폼의 「추가인원 예약하러가기」 버튼이 이 주소를 새 창으로 엽니다. 비워 두면
                버튼이 나오지 않고 인원 상한만 안내됩니다.
              </p>
            </div>
          )}
        </div>

        {/* 이용 가능 기간 — 위 신청기간 블록 **밖**에 둔다. isAlwaysOpen은 "언제
            신청하나"이고 이건 "언제 이용하나"라, 상시모집이면서 특정 기간만 이용
            가능한 캠페인이 정상적인 조합이다. */}
        <CampaignVisitWindowFields
          enabled={hasVisitPeriod}
          onEnabledChange={(v) => setValue('hasVisitPeriod', v, { shouldDirty: true })}
          startAt={visitPeriodStartAt}
          endAt={visitPeriodEndAt}
          onPeriodChange={({ startAt, endAt }) => {
            setValue('visitPeriodStartAt', startAt, { shouldDirty: true });
            setValue('visitPeriodEndAt', endAt, { shouldDirty: true });
            // 기간을 좁히면 밖으로 밀려난 불가일은 그 자리에서 버린다 — 남겨 두면
            // 화면엔 안 보이는데 저장에서 거절당한다.
            if (startAt && endAt) {
              setValue(
                'visitBlockedDates',
                visitBlockedDates.filter((d) => d >= startAt && d <= endAt),
                { shouldDirty: true },
              );
            }
          }}
          blockedDates={visitBlockedDates}
          onBlockedDatesChange={(next) =>
            setValue('visitBlockedDates', next, { shouldDirty: true })
          }
        />

        {/* 기자단은 업장을 방문하지 않아 이용 시간 자체가 없다 — 체크박스를 감춘다.
            켜 둔 채로 유형만 바꾼 경우를 대비해 payload와 서버가 false로 못박는다. */}
        {!isPaidArticle(watchedCampaignType as CampaignType) && (
          <div className="border-border space-y-3 rounded-md border p-4">
            <Controller
              name="collectsApplicantTime"
              control={control}
              render={({ field }) => (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="collectsApplicantTime"
                    checked={field.value}
                    onCheckedChange={(v) => field.onChange(!!v)}
                  />
                  <Label htmlFor="collectsApplicantTime" className="cursor-pointer">
                    이용 시간 수집
                  </Label>
                </div>
              )}
            />
            <p className="text-muted-foreground text-xs">
              체크 시 인플루언서 신청 폼에서 이용 희망일 외에 시간까지 입력 받습니다.
            </p>
          </div>
        )}

        {/* 지도 — 예전엔 테마(맛집·마사지·쇼핑)가 「방문 및 예약 안내」 섹션과 지도를
            동시에 게이트했다. 이제 섹션은 유형이, 지도는 이 토글이 정한다(2026-08-13).
            언어 무관 값이라 언어 탭 밖에 둔다. */}
        <div className="border-border space-y-3 rounded-md border p-4">
          <Controller
            name="showMap"
            control={control}
            render={({ field }) => (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="showMap"
                  checked={field.value}
                  onCheckedChange={(v) => field.onChange(!!v)}
                />
                <Label htmlFor="showMap" className="cursor-pointer">
                  지도 표시
                </Label>
              </div>
            )}
          />
          <p className="text-muted-foreground text-xs">
            체크 시 캠페인 상세 페이지에 구글 지도가 표시됩니다. 테마와 무관하게 켜고 끌 수
            있습니다.
          </p>
          {watchedShowMap && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="mapQuery">지도 위치 (언어 공통)</Label>
                <Button asChild variant="ghost" size="sm">
                  <a
                    href="https://developers.google.com/maps/documentation/places/web-service/place-id"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MapPin className="mr-1 h-4 w-4" />
                    Place ID 찾기
                  </a>
                </Button>
              </div>
              <p className="text-muted-foreground text-xs">
                오른쪽 “Place ID 찾기”에서 업체를 검색해 나오는 <b>Place ID 값만</b> 복사해
                붙여넣으세요 (예: <code>ChIJ…</code>). <code>place_id:</code> 접두어는 불필요.
                비워두면 지도를 표시하지 않습니다.
              </p>
              <Input
                id="mapQuery"
                {...register('mapQuery')}
                placeholder="예: ChIJ0T2NLikpdTERKxE8d61aX_E"
              />
            </div>
          )}
        </div>

        <CampaignExtraScheduleFields
          value={extraSchedules}
          onChange={setExtraSchedules}
          disabled={pending}
        />

        <div className="border-border space-y-3 rounded-md border p-4">
          <Label>필수 소셜 채널 *</Label>
          <p className="text-muted-foreground text-xs">
            신청자가 URL을 반드시 입력해야 하는 채널을 선택하세요 (최소 1개). 나머지 채널은 신청
            폼에서 선택 입력으로 노출됩니다.
          </p>
          <Controller
            name="requiredSocials"
            control={control}
            rules={{ validate: (v) => v.length > 0 || '최소 1개 채널을 선택해주세요.' }}
            render={({ field }) => (
              <div className="flex flex-wrap gap-4">
                {SOCIAL_PLATFORMS.map((p) => {
                  const checked = field.value.includes(p);
                  return (
                    <label key={p} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(v) =>
                          field.onChange(
                            v === true ? [...field.value, p] : field.value.filter((x) => x !== p),
                          )
                        }
                      />
                      {SOCIAL_PLATFORM_LABEL[p]}
                    </label>
                  );
                })}
              </div>
            )}
          />
          {errors.requiredSocials && (
            <p className="text-destructive text-sm">{errors.requiredSocials.message}</p>
          )}
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>썸네일 이미지</Label>
            <p className="text-muted-foreground text-xs">
              카드에 노출되는 1장 · 800 × 600 px 권장 (4:3 비율) · {CAMPAIGN_IMAGE_MAX_LABEL} 이하
            </p>
            <Controller
              name="thumbnailUrl"
              control={control}
              render={({ field }) => (
                <ImageUploadField value={field.value} onChange={field.onChange} />
              )}
            />
          </div>
          <div className="space-y-2">
            <Label>상세페이지 이미지</Label>
            <p className="text-muted-foreground text-xs">
              상세 페이지 상단의 세로 이미지 · 최대 {CAMPAIGN_DETAIL_IMAGE_MAX}장 · 가로 800 px 권장
              (세로 길이는 자유) · 장당 {CAMPAIGN_IMAGE_MAX_LABEL} 이하 · 카드를 드래그해 순서를
              바꾸면 그 순서대로 위에서 아래로 이어 붙어 노출됩니다.
            </p>
            <Controller
              name="detailImageUrls"
              control={control}
              render={({ field }) => (
                <SortableImageField
                  value={field.value}
                  onChange={field.onChange}
                  max={CAMPAIGN_DETAIL_IMAGE_MAX}
                  itemLabel="상세페이지 이미지"
                />
              )}
            />
          </div>
        </div>

        {/* 필수 삽입 키워드·해시태그는 다국어 본문이 아니라 여기 있다 — 게시물에 그대로
            넣어야 하는 문자열이라 번역 대상이 아니고, 리턴 콘텐츠 제목과 기계적으로
            대조하려면 구조화된 목록이어야 한다.

            둘을 나눠 받는 이유: 제목 대조는 키워드만 본다. 해시태그는 본문 태그 영역에
            다는 값이라 제목에 없는 게 정상이고, 함께 대조하면 정상 작성자에게 "누락"
            경고가 상시 뜬다. */}
        <div className="space-y-2">
          <Label htmlFor="requiredKeywords">필수 삽입 키워드</Label>
          <p className="text-muted-foreground text-xs">
            인플루언서가 포스팅 <strong>제목</strong>에 반드시 넣어야 하는 키워드입니다. 리턴 콘텐츠
            검수 시 이 목록만 제목과 대조합니다. 띄어쓰기를 포함한 구문(예: 푸꾸옥 중부 카페)도
            그대로 입력하세요.
          </p>
          <Controller
            name="requiredKeywords"
            control={control}
            render={({ field }) => (
              <KeywordTagInput kind="keyword" value={field.value} onChange={field.onChange} />
            )}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="requiredHashtags">필수 삽입 해시태그</Label>
          <p className="text-muted-foreground text-xs">
            포스팅에 달아야 하는 해시태그입니다. 상세 페이지에 안내로만 노출되고{' '}
            <strong>제목 자동 검사에는 쓰이지 않습니다</strong>.
          </p>
          <Controller
            name="requiredHashtags"
            control={control}
            render={({ field }) => (
              <KeywordTagInput kind="hashtag" value={field.value} onChange={field.onChange} />
            )}
          />
        </div>

        {/* 다국어 콘텐츠 — 한국어 필수, 영어/베트남어는 비우면 한국어로 노출됨.
            본문 섹션 구성은 위에서 고른 유형(campaignType)에 따른다. */}
        <div className="border-border space-y-3 rounded-md border p-4">
          <Label className="text-base">콘텐츠</Label>
          <Tabs defaultValue="ko">
            <TabsList>
              {LOCALES.map((l) => (
                <TabsTrigger key={l} value={l}>
                  {LOCALE_LABELS[l]}
                  {req(l)}
                </TabsTrigger>
              ))}
            </TabsList>
            {LOCALES.map((l) => (
              <TabsContent key={l} value={l} className="space-y-4 pt-4">
                <div className="space-y-2">
                  <Label htmlFor={`title-${l}`}>타이틀{req(l)}</Label>
                  <Input
                    id={`title-${l}`}
                    value={title[l]}
                    onChange={(e) => setTitle((t) => ({ ...t, [l]: e.target.value }))}
                    placeholder="예: 다낭 바나힐 투어 체험단"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`intro-${l}`}>소개{req(l)}</Label>
                  <Textarea
                    id={`intro-${l}`}
                    value={intro[l]}
                    onChange={(e) => setIntro((t) => ({ ...t, [l]: e.target.value }))}
                    placeholder="목록 카드와 상세 페이지 상단에 노출되는 짧은 설명"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`businessName-${l}`}>업체명{req(l)}</Label>
                  <Input
                    id={`businessName-${l}`}
                    value={businessName[l]}
                    onChange={(e) => setBusinessName((t) => ({ ...t, [l]: e.target.value }))}
                    placeholder="Campaign Hub"
                  />
                </div>

                {bodySections.map(({ key, label, help }) => (
                  <Fragment key={key}>
                    <div className="space-y-2">
                      <Label>{label}</Label>
                      <p className="text-muted-foreground text-xs">{help}</p>

                      {/* 섹션 리치텍스트 **위에** 얹히는 요약 한 줄 — 입력 순서도
                        상세 페이지 표시 순서와 같게 둔다. 본문에 문장으로 섞여 있던
                        값을 구조화한 것이라 기자단 선정 알림톡 치환에도 쓰인다.
                        (원고료 금액은 언어 무관 단일 값이라 탭 밖, 유형 선택 아래에 있다.) */}
                      {key === 'contentGuideBody' && (
                        <div className="border-border space-y-1 rounded-md border p-3">
                          <Label htmlFor={`contentGuideSummary-${l}`}>
                            한 줄 요약 ({LOCALE_LABELS[l]})
                          </Label>
                          <Input
                            id={`contentGuideSummary-${l}`}
                            value={contentGuideSummary[l]}
                            maxLength={CONTENT_GUIDE_SUMMARY_MAX_LENGTH}
                            placeholder="예) 방문 사진 5장 이상 + 지정 키워드 3개 포함"
                            onChange={(e) =>
                              setContentGuideSummary((prev) => ({ ...prev, [l]: e.target.value }))
                            }
                          />
                          <p className="text-muted-foreground text-xs">
                            콘텐츠 가이드 본문 맨 위에 한 줄로 표시되고, 선정 안내 알림톡의
                            가이드라인 안내 자리에 들어갑니다. 비워두면 표시되지 않습니다.
                          </p>
                        </div>
                      )}

                      <CampaignBodyEditor
                        // restoreNonce: 초안을 불러오면 에디터를 다시 만들어야 한다
                        // (initialContent는 마운트 때 한 번만 읽힌다).
                        key={
                          key === 'noticeBody'
                            ? `noticeBody-${l}-${watchedCampaignType}-${restoreNonce}`
                            : `${key}-${l}-${restoreNonce}`
                        }
                        initialContent={bodies[key][l]}
                        onChange={(doc) =>
                          setBodies((prev) => ({ ...prev, [key]: { ...prev[key], [l]: doc } }))
                        }
                      />
                    </div>
                  </Fragment>
                ))}
              </TabsContent>
            ))}
          </Tabs>
        </div>

        <CampaignExtraSectionFields
          value={extraSections}
          onChange={setExtraSections}
          disabled={pending}
        />
      </div>

      {serverError && <p className="text-destructive text-sm">{serverError}</p>}

      {/* 자동으로 보관되고 있다는 것을 알려 준다 — 「저장하지 않고 나가기」를 눌러야
          하는 순간에 이 표시를 본 기억이 남아 있어야 되찾을 생각을 한다. */}
      {draft.saving ? (
        <p className="text-muted-foreground text-xs">임시 저장중...</p>
      ) : draft.savedAt !== null ? (
        <p className="text-muted-foreground text-xs">
          임시저장 완료({formatDraftTime(draft.savedAt)})
        </p>
      ) : null}

      <div className="flex gap-3">
        <Button
          type="button"
          variant="outline"
          className="flex-1"
          // router.push는 훅의 링크 가로채기에 걸리지 않는다 — 같은 창으로 여기서 묻는다.
          onClick={() =>
            leaveGuard.requestLeave(() => {
              setNavigatingAway(true);
              leaveGuard.leaveTo(cancelHref);
            })
          }
          disabled={pending || deletePending}
        >
          취소
        </Button>
        <Button type="submit" className="flex-1" disabled={pending || deletePending}>
          {pending ? (isEdit ? '저장 중…' : '생성 중…') : isEdit ? '저장하기' : '생성하기'}
        </Button>
      </div>

      {isEdit && (
        <div className="border-destructive/30 mt-2 flex items-center justify-between rounded-md border border-dashed p-3">
          <p className="text-muted-foreground text-sm">
            캠페인을 삭제하면 모든 노출 화면에서 사라집니다. 신청 내역은 보관됩니다.
          </p>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="destructive" disabled={pending || deletePending}>
                {deletePending ? '삭제 중…' : '캠페인 삭제'}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>이 캠페인을 삭제하시겠습니까?</AlertDialogTitle>
                <AlertDialogDescription>
                  「{initial?.titleKo}」이(가) 공개 화면과 목록에서 모두 사라집니다. 신청 내역은
                  그대로 보관되며, &lsquo;삭제된 캠페인&rsquo; 화면에서 복원할 수 있습니다.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>취소</AlertDialogCancel>
                <AlertDialogAction onClick={onDelete}>삭제</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

      {/* 신청이 접수된 캠페인의 정체성이 바뀔 때 받는 확인. 바뀌는 항목을 before → after로
          펼쳐 보여 준다 — 「정말 저장할까요?」만 띄우면 무엇이 달라지는지 안 보여
          습관적으로 넘기게 된다. */}
      <AlertDialog
        open={repurpose !== null}
        onOpenChange={(open) => {
          if (!open) setRepurpose(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              기존 신청 {initial?.applicationCount}건이 등록된 캠페인을 변경하시겠습니까?
            </AlertDialogTitle>
            <AlertDialogDescription>
              아래 항목이 바뀌면 기존 신청자에게는 신청시점과 다른 캠페인이 보이게 됩니다.
              <br />
              수정된 내용은 되돌릴 수 없습니다.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="bg-muted/40 space-y-1 rounded-md p-3 text-sm">
            {repurpose?.changes.map((c) => (
              <li key={c.label}>
                <span className="text-muted-foreground">{c.label}</span>{' '}
                <span className="line-through">{c.from || '(비어 있음)'}</span>
                {' → '}
                <strong>{c.to || '(비어 있음)'}</strong>
              </li>
            ))}
          </ul>

          <AlertDialogFooter>
            <AlertDialogCancel>돌아가기</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const held = repurpose;
                setRepurpose(null);
                if (held) onSubmit(held.data, true);
              }}
            >
              무시하고 저장
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 미저장 이탈 확인. Radix가 body로 포털하므로 이 <form> 안에 둬도 중첩 폼이
          되지 않는다. 임시 보관이 실제로 이뤄진 뒤에만(savedAt) 되찾을 수 있다고
          안내한다 — 시크릿 모드·용량 초과로 보관을 접었을 수 있다. */}
      <UnsavedChangesPrompt
        open={leaveGuard.prompting}
        onOpenChange={leaveGuard.setPrompting}
        onConfirm={leaveGuard.confirmLeave}
        description={
          draft.savedAt !== null
            ? '입력한 내용은 임시저장되어 있어, 다시 들어올 때 불러올 수 있습니다.'
            : '지금 이 화면을 벗어나면 입력한 내용이 사라집니다.'
        }
        confirmLabel="저장하지 않고 나가기"
      />

      {/* 임시저장본이 있으면 폼에 손대기 전에 정하게 한다(배너로 미룰 수 있게 두면
          그동안의 입력이 그 위에 덮인다). */}
      <DraftRestorePrompt
        open={availableDraft !== null}
        savedAtLabel={availableDraft ? formatDraftTime(availableDraft.savedAt) : ''}
        stale={availableDraft?.stale}
        onRestore={restoreDraft}
        onDiscard={discardDraft}
      />
    </form>
  );
}

// File picker + Supabase Storage uploader. Reuses uploadCampaignImageAction
// (same bucket as BlockNote in-body images). Resulting URL is written to the
// form field via onChange; the field still serializes as a string URL on
// submit, so the Server Action / DB shape is unchanged.
function ImageUploadField({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // 업로드 전 1차 검사 — 10MB 넘는 파일을 올렸다가 거절되는 왕복을 없앤다.
    const invalid = validateCampaignImageFile(file);
    if (invalid) {
      toast.error(`${file.name}: ${invalid}`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    const fd = new FormData();
    fd.append('file', file);
    startTransition(async () => {
      const result = await uploadCampaignImageAction(fd);
      if (!result.ok) {
        toast.error(result.error);
      } else {
        onChange(result.url);
      }
      // Reset the native input so re-selecting the same file still fires onChange.
      if (fileInputRef.current) fileInputRef.current.value = '';
    });
  };

  return (
    <div className="space-y-2">
      {value && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={value}
          alt="업로드된 이미지"
          className="border-border max-h-48 w-auto rounded-md border"
        />
      )}
      <div className="flex items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept={CAMPAIGN_IMAGE_MIME_TYPES.join(',')}
          onChange={onFileChange}
          disabled={pending}
          className="hidden"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fileInputRef.current?.click()}
          disabled={pending}
        >
          {pending ? '업로드 중…' : value ? '이미지 교체' : '이미지 선택'}
        </Button>
        {value && !pending && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>
            제거
          </Button>
        )}
      </div>
    </div>
  );
}

// Fee amounts are long round numbers (350000), so the input shows thousands
// separators while typing (2026-11-30 운영 요청). The form value stays a
// digits-only string (FormValues.paidArticleFee) so validation and the payload
// are unchanged. type="number" can't show commas, hence text + numeric keypad.
const FEE_INPUT_MAX_DIGITS = 12;

function feeDigits(raw: string): string {
  return raw
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, FEE_INPUT_MAX_DIGITS);
}

function formatFeeDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Caret index in `formatted` right after its n-th digit — keeps the cursor on
// the same digit when commas are inserted or removed around it.
function caretAfterDigits(formatted: string, n: number): number {
  if (n <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (/\d/.test(formatted[i]) && ++seen === n) return i + 1;
  }
  return formatted.length;
}

function FeeAmountField({
  value,
  onChange,
  onBlur,
  hint,
}: {
  value: string;
  onChange: (digits: string) => void;
  onBlur: () => void;
  hint: React.ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const formatted = formatFeeDigits(feeDigits(value));

  useLayoutEffect(() => {
    if (pendingCaret.current === null || !inputRef.current) return;
    inputRef.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [formatted]);

  return (
    <div className="border-border space-y-1 rounded-md border p-3 sm:max-w-md">
      <Label htmlFor="paidArticleFee">원고료 금액 *</Label>
      <div className="flex items-center gap-2">
        <Input
          ref={inputRef}
          id="paidArticleFee"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="350,000"
          value={formatted}
          onBlur={onBlur}
          onChange={(e) => {
            const raw = e.target.value;
            const caret = e.target.selectionStart ?? raw.length;
            const digitsBeforeCaret = feeDigits(raw.slice(0, caret)).length;
            const next = feeDigits(raw);
            pendingCaret.current = caretAfterDigits(
              formatFeeDigits(next),
              Math.min(digitsBeforeCaret, next.length),
            );
            onChange(next);
          }}
        />
        <span className="text-muted-foreground shrink-0 text-sm">원</span>
      </div>
      <p className="text-muted-foreground text-xs">{hint}</p>
    </div>
  );
}
