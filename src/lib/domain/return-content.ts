import { isPaidArticle, type CampaignType } from './campaign';
import {
  attachmentPathsFromJson,
  parseReturnCaptures,
  type ReturnCapture,
  type ReturnDocument,
} from './return-document';
import type { ReturnMedia } from './return-media';

export type ReturnContentStatus = 'submitted' | 'approved' | 'rejected';

// 제출한 후기 글 한 건. 한 캠페인에 여러 글을 쓰는 경우가 실제로 있어 2026-08-14부터
// 배열이 됐다.
//
// 배너 신고와 캡쳐가 **글마다** 붙는 이유: 여러 글 중 일부만 배너 표기가 빠지거나
// 일부만 상단에 노출되는 게 정상적인 상황이라, 제출 전체로 뭉뚱그리면 검수자가 어느
// 글을 열어봐야 하는지 알 수 없다.
export interface ReturnLink {
  url: string;
  // 제출자가 "이 글 본문에 스폰서 배너를 삽입했다"고 신고했는지. 검증된 사실이 아니라
  // 자기신고값이므로 검수 화면에서도 그렇게 읽히도록 표기한다.
  bannerInserted: boolean;
  // 상단 노출형 기자단 건만. 그 외 타입은 폼에 칸이 없으므로 항상 빈 배열.
  captures: ReturnCapture[];
}

// 후기 URL 개수 상한. 폼이 이 값으로 [+ 링크 추가]를 감추고, 제출 시 서버가 다시 센다.
export const RETURN_LINK_MAX_COUNT = 10;

// 다른 파서들과 같은 규약 — 한 원소라도 어긋나면 그것만 버리고 나머지는 살린다.
// url이 없으면 보여줄 게 없으므로 그 링크는 통째로 버린다.
export function parseReturnLinks(raw: unknown): ReturnLink[] {
  if (!Array.isArray(raw)) return [];
  const links: ReturnLink[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const l = item as Record<string, unknown>;
    if (typeof l.url !== 'string' || l.url.length === 0) continue;
    links.push({
      url: l.url,
      bannerInserted: l.bannerInserted === true,
      captures: parseReturnCaptures(l.captures),
    });
  }
  return links;
}

// links JSON에서 캡쳐 경로만 긁어 온다 — 고아 파일 정리·삭제 거부 판정용이라
// attachmentPathsFromJson과 같은 이유로 관대하다(모르면 남긴다).
export function capturePathsFromLinksJson(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const paths: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    paths.push(...attachmentPathsFromJson((item as Record<string, unknown>).captures));
  }
  return paths;
}

export interface ReturnContent {
  id: string;
  applicationId: string;
  // 제출한 후기 글들(최소 1건). 배열 순서 = 화면 순서.
  links: ReturnLink[];
  // 제출 시각. 검수 대기 중에 제출자가 고치면 마지막 수정 시각으로 다시 찍힌다 —
  // 「기한 경과 제출」 판정도 이 값을 본다.
  submittedAt: string;
  // 검수 대기 중 제출자가 마지막으로 고친 시각. 고친 적이 없으면 undefined.
  // 어드민 검수 화면의 「제출자 수정 …」 표시용.
  editedAt?: string;
  status: ReturnContentStatus;
  reviewNote?: string;
  // 함께 제출한 **정산 서류**(기자단 캠페인만, 그 외는 빈 배열). 상단 노출 캡쳐는
  // 여기 없다 — links[i].captures에 있다. **비공개 버킷 경로**를 담으므로 이 값만으로는
  // 열 수 없다: 열람은 createReturnDocumentUrlAction이 권한을 확인한 뒤 발급하는
  // 5분 서명 URL로만.
  documents: ReturnDocument[];
  // 함께 제출한 **체험 사진·영상**(체험단 계열만, 그 외는 빈 배열). 선택 항목이라
  // 체험단이어도 비어 있을 수 있다. documents와 다른 비공개 버킷
  // (return-experience-media) 경로이므로 열람 액션도 다르다 —
  // createReturnMediaUrlsAction이 일괄 서명 URL을 발급한다.
  media: ReturnMedia[];
  // 이 제출이 몇 번째인지(1부터). 2 이상이면 재제출 건이다.
  attempt: number;
  // 재제출로 밀려난 이전 제출본, 최신순. 처음 제출이면 빈 배열.
  history: ReturnContentAttempt[];
}

// 글 **제목**에 없는 필수 키워드만 골라 돌려준다(등록 순서 유지). 빈 배열이면 통과.
//
// 제목만 본다 — 상단 노출은 제목이 관건이고, 담당부서 기준도 "제목에만 포함되면 된다"다.
// 본문은 보지 않으므로 페이지 HTML을 들고 다닐 필요가 없다(fetchNaverPost가 제목만 준다).
//
// 공백·대소문자를 무시한다: `나트랑 차량투어`로 등록해도 제목의 `나트랑차량투어`를
// 찾는다(반대도 마찬가지). 한국어는 어미가 붙어도 부분 문자열로 잡히므로 형태소
// 분석까지는 가지 않는다.
export function missingKeywordsInTitle(keywords: readonly string[], title: string): string[] {
  const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  const flatTitle = squash(title);
  return keywords.filter((keyword) => {
    const needle = squash(keyword);
    return needle.length === 0 || !flatTitle.includes(needle);
  });
}

// 현재 제출 + 지난 제출을 한 목록으로(최신순). 화면이 "몇 차에 무엇을 냈는지"를
// 한 자리에서 보여줄 때 쓴다 — 현재 제출을 따로 그리면 같은 정보가 두 번 나온다.
//
// 어드민 검수 화면은 현재 제출을 크게 띄우고 지난 것만 접어 두므로 이 헬퍼를 쓰지
// 않는다(지금 검수할 대상이 목록 안에 묻히면 안 된다).
export function allReturnAttempts(
  returnContent: ReturnContent | undefined,
): ReturnContentAttempt[] {
  if (!returnContent) return [];
  return [
    {
      id: returnContent.id,
      attempt: returnContent.attempt,
      links: returnContent.links,
      documents: returnContent.documents,
      media: returnContent.media,
      submittedAt: returnContent.submittedAt,
      // 현재 제출의 검수 상태 — 아직 검수 전이면 submitted다.
      reviewStatus: returnContent.status,
      reviewNote: returnContent.reviewNote,
    },
    ...returnContent.history,
  ];
}

// 이력에 보관된 과거 제출 한 건. 되돌릴 수 없는 기록이라 수정 경로가 없다.
export interface ReturnContentAttempt {
  id: string;
  attempt: number;
  links: ReturnLink[];
  documents: ReturnDocument[];
  media: ReturnMedia[];
  submittedAt: string;
  // 이 제출이 받은 검수 결과 — 보통 rejected.
  reviewStatus: ReturnContentStatus;
  reviewNote?: string;
  reviewedAt?: string;
}

// 콘텐츠 등록기간: 기준일 포함 10일 — 예) 기준일 6/10 → 6/19 24:00까지.
// 즉 마감 instant = 기준일 + 9일의 끝(자정 직전), KST 기준. 기준일이 무엇인지는
// contentDueAtFor가 정한다.
export const RETURN_CONTENT_WINDOW_DAYS = 10;

// 마감 임박 알림 임계값 — 마감 N일 전부터 마이페이지 텍스트·로그인 모달·뱃지에
// 노출 (2026-06-24 회의: "마감일이 3일 전입니다").
export const RETURN_REMINDER_DAYS = 3;

// 알림톡 자동 발송 시점 — 마감 캘린더 2일 전(예: 6/19 마감 → 6/17 09:00,
// 2026-06-24 회의 결정). 잔여 시간으로는 2일 15시간이라 승인 템플릿 본문의
// "3일 남아"와도 어긋나지 않는다. UI 임박 임계값과 의미가 달라 별도 상수로 둔다.
export const RETURN_REMINDER_SEND_DAYS_LEFT = 2;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// instant를 KST 기준 그 날 00:00 instant(ms)로 내린다 — 달력 일수 비교용.
function startOfKstDayMs(ms: number): number {
  const shifted = ms + KST_OFFSET_MS;
  return Math.floor(shifted / DAY_MS) * DAY_MS - KST_OFFSET_MS;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// 기준일(그 날 00:00 UTC로 읽히는 @db.Date)로부터 마감 instant를 계산한다.
// 마지막 허용일 = D + 9, 그 날의 23:59:59.999 KST = D+9 14:59:59.999 UTC.
export function contentDueAtFromVisitDate(visitDate: Date): Date {
  return new Date(
    Date.UTC(
      visitDate.getUTCFullYear(),
      visitDate.getUTCMonth(),
      visitDate.getUTCDate() + (RETURN_CONTENT_WINDOW_DAYS - 1),
      14,
      59,
      59,
      999,
    ),
  );
}

// 임의 instant를 그 instant가 속한 **KST 달력 날짜**를 기준일로 삼아 마감으로 옮긴다.
// 전환이 몇 시에 일어났는지는 보지 않는다 — 10/20 09:00에 넘기든 23:00에 넘기든
// 같은 날이면 마감이 같아야 한다(관리자의 작업 시각이 인플루언서의 기한을 바꾸면
// 안 된다).
function contentDueAtFromInstant(at: Date): Date {
  const kstMidnightUtc = new Date(startOfKstDayMs(at.getTime()) + KST_OFFSET_MS);
  return contentDueAtFromVisitDate(kstMidnightUtc);
}

// 이 지원 건의 리턴 마감. 기준일이 유형별로 다르다.
//
//   기자단   → 컨텐츠 발행 가능일(Application.visitDate). 참여 확정 즉시 리턴 대기라
//              "체험"이라는 구간이 없어 전환 시점이 곧 확정 시점이고, 그걸 기준으로
//              잡으면 발행 가능일보다 앞선 마감이 나온다.
//   체험단   → **리턴 대기로 전환된 날**. 체험이 실제로 끝난 뒤 관리자가 넘기므로 그
//              날이 곧 체험 완료일이다. 이용일(visitDate)을 기준으로 삼으면 숙소처럼
//              이용일이 체크인인 캠페인에서 체험 중에 기한이 흘러간다.
//
// 그래서 체험단은 마감이 **미리 정해지지 않는다** — 전환 전까지 contentDueAt은 NULL이고
// 캠페인 상세는 날짜가 아니라 규칙("체험 완료 후 10일 이내")만 보여준다.
export function contentDueAtFor(args: {
  campaignType: CampaignType;
  visitDate: Date;
  // 리턴 대기로 넘어가는 시점. 체험단만 쓴다. 테스트·재현을 위해 주입받는다.
  now?: Date;
}): Date {
  return isPaidArticle(args.campaignType)
    ? contentDueAtFromVisitDate(args.visitDate)
    : contentDueAtFromInstant(args.now ?? new Date());
}

// 발행 가능일이 바뀔 때 리턴 마감을 따라 옮길지. null이면 그대로 둔다.
//
// **기자단 전용이다**(호출부 scheduleDueDateUpdate가 isPaidArticle로 거른다).
// 체험단은 마감이 이용일이 아니라 리턴 대기 전환일에서 나와 다시 계산할 수 없다 —
// 이용일 차이만큼 평행 이동한다(아래 shiftedContentDueAt).
//
// **관리자가 손으로 옮긴 마감은 건드리지 않는다.** contentDueAtFromVisitDate가 결정적
// 함수라 스키마를 늘리지 않고도 판별할 수 있다 — 지금 마감이 *이전* 일정일에서 계산한
// 값과 정확히 같으면 아직 파생값이고, 다르면 updateContentDueDateAction이 덮어쓴
// 값이다. 후자는 인플루언서와 협의한 결과라 날짜 변경이 뒤엎으면 안 된다.
export function nextContentDueAt(args: {
  previousVisitDate: Date;
  nextVisitDate: Date;
  currentDueAt: Date | null;
}): Date | null {
  if (!args.currentDueAt) return null;
  const derived = contentDueAtFromVisitDate(args.previousVisitDate);
  if (args.currentDueAt.getTime() !== derived.getTime()) return null;
  return contentDueAtFromVisitDate(args.nextVisitDate);
}

// 체험단 리턴 대기 건의 이용일이 바뀔 때 리턴 마감을 **같은 일수만큼** 옮긴다.
// null이면 그대로 둔다(마감이 없거나 날짜가 그대로인 경우).
//
// 기자단(nextContentDueAt)과 규칙이 다른 이유: 체험단 마감은 이용일이 아니라 리턴
// 대기 전환일에서 나오므로 이용일로 다시 계산할 수 없다. 그래서 이용일이 움직인
// 일수(차이)만큼 지금 마감을 평행 이동한다(2026-11-17 운영 결정).
//
// **관리자가 「마감일 변경」으로 손으로 옮긴 마감도 그 값을 기준으로 옮긴다** — 기자단과
// 반대다. 이용일이 밀리면 체험도 그만큼 밀리고, 협의로 정한 여유 기간은 유지돼야 한다.
//
// 두 이용일은 모두 UTC 자정 instant(@db.Date)라 차이가 정확히 일 단위이고, 마감은
// 23:59:59.999 KST로 정렬된 instant라 일 단위로 더해도 그 정렬이 유지된다.
export function shiftedContentDueAt(args: {
  previousVisitDate: Date;
  nextVisitDate: Date;
  currentDueAt: Date | null;
}): Date | null {
  if (!args.currentDueAt) return null;
  const deltaMs = args.nextVisitDate.getTime() - args.previousVisitDate.getTime();
  if (deltaMs === 0) return null;
  return new Date(args.currentDueAt.getTime() + deltaMs);
}

// 관리자가 재설정하는 마감일(YYYY-MM-DD, 마지막 허용일)을 그 날 23:59:59.999 KST
// instant로 변환한다.
export function endOfKstDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 14, 59, 59, 999));
}

// 마감 경과 여부 — contentDueAt이 없으면(미설정) 경과로 보지 않는다.
//
// **이 값은 제출을 막지 않는다.** 마감이 지나도 인플루언서 쪽 제출 폼은 열린
// 상태를 유지하고(2026-08-24 결정), 경과 여부는 "늦었다"는 경고·독촉·어드민의
// 「기한 경과 제출」 표시에만 쓴다. 이름에 expired를 쓰지 않는 이유가 이것이다 —
// 만료라고 부르면 다시 제출 차단 조건으로 읽힌다.
export function isReturnDeadlinePassed(
  contentDueAt: string | null | undefined,
  now: Date,
): boolean {
  if (!contentDueAt) return false;
  return now.getTime() > Date.parse(contentDueAt);
}

// 이 제출이 마감 이후에 들어왔는지. 어드민 검수 화면의 「기한 경과 제출」 표시용 —
// 제출 폼이 마감 뒤에도 열려 있으므로, 늦게 들어온 건임을 검수자가 화면에서 알 수
// 있어야 한다(제출 자체는 정상 처리된다).
export function isLateReturnSubmission(
  submittedAt: string,
  contentDueAt: string | null | undefined,
): boolean {
  if (!contentDueAt) return false;
  return Date.parse(submittedAt) > Date.parse(contentDueAt);
}

// 마감일(마지막 허용일)까지 남은 달력 일수(KST). 오늘=마감일이면 0, 어제 마감이면
// 음수. 마감 임박 텍스트·뱃지·모달에서 공통으로 쓴다.
export function returnDaysLeft(contentDueAt: string, now: Date): number {
  return Math.round(
    (startOfKstDayMs(Date.parse(contentDueAt)) - startOfKstDayMs(now.getTime())) / DAY_MS,
  );
}

// 마감 instant(ISO)를 "YYYY-MM-DD" KST 날짜 문자열로 — 마지막 허용일 표시용.
export function formatKstDueDate(contentDueAt: string): string {
  const kst = new Date(Date.parse(contentDueAt) + KST_OFFSET_MS);
  return `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(kst.getUTCDate())}`;
}

// instant(ISO)를 "YYYY-MM-DD HH:mm" KST 날짜·시각 문자열로.
export function formatKstDateTime(iso: string): string {
  const kst = new Date(Date.parse(iso) + KST_OFFSET_MS);
  return (
    `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(kst.getUTCDate())} ` +
    `${pad2(kst.getUTCHours())}:${pad2(kst.getUTCMinutes())}`
  );
}
