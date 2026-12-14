// Dev/test seed data — never runs in production.
//
// All seed records use UUIDs in the `00000000-0000-0000-0000-0000000000xx`
// namespace so they can be visually distinguished from real signup data in
// Table Editor or queries. Re-running this script is safe (uses upsert).
//
// Profile rows are created directly without corresponding auth.users entries,
// so you can't sign in as a seeded user — they exist purely to populate the
// data views. To act AS one of these roles, sign up via /signup and ask
// admin to promote you, or update profiles.role manually in Table Editor.

import { randomUUID } from 'crypto';
import { PrismaClient, type Prisma } from '@prisma/client';

import {
  contentDueAtFromVisitDate,
  EVENT_NOTICE_DEFAULT_ITEMS,
  PAID_ARTICLE_NOTICE_DEFAULT_ITEMS,
  RETURN_CONTENT_WINDOW_DAYS,
  SPONSORSHIP_NOTICE_DEFAULT_ITEMS,
} from '@/lib/domain';
import { kstToday } from '@/lib/kst';
import { normalizePhone } from '@/lib/phone';

const prisma = new PrismaClient();

const DAY_MS = 24 * 60 * 60 * 1000;

// 오늘(KST)로부터 `offset`일 떨어진 날짜. `@db.Date` 칼럼용이라 UTC 자정으로 만든다
// (Prisma가 DATE를 그 규약으로 왕복시킨다 — KST 오프셋을 더하면 하루 밀린다).
//
// **날짜에 의미가 "오늘 기준 상대 위치"인 값은 전부 이걸 쓴다.** 절대 날짜로 박아 두면
// 시간이 지나면서 시드가 조용히 썩는다: 신청기간이 전부 과거가 되어 모든 캠페인이
// 마감(isCampaignClosed)으로 보이고, 아직 안 간 신청 건의 이용일이 과거가 되어 「선정됨」
// 카드가 지난 날짜를 가리킨다. 리턴 마감 쪽에서 이미 같은 일이 있었다
// (2026-09-15, 아래 visitDateForDueIn 주석).
//
// **"지나간 일"도 오늘 기준으로 둔다**(2026-11-03). 예전에는 완료·노쇼·취소·반려 건의
// 이용일과 그 뒤의 제출·검수·문의 시각을 절대 날짜로 박아 두었는데, 시간이 지나자 전부
// 몇 달 전 일이 되어 어드민 목록·이력이 실제 운영과 동떨어져 보였다. 지금은 음수 offset으로
// 적고, **한 시나리오 안의 간격(이용 → 제출 → 검수, 요청 → 처리)은 원래 값 그대로**
// 둔다 — 간격이 곧 시나리오다(기한 내 제출, "이틀 뒤로" 같은 요청 사유).
const dayFromToday = (offset: number): Date =>
  new Date(new Date(`${kstToday()}T00:00:00Z`).getTime() + offset * DAY_MS);

// 같은 날짜를 'YYYY-MM-DD' 문자열로. 관리자 정의 추가 일정(extraSchedules)처럼 날짜를
// Date가 아니라 문자열로 담는 자리에 쓴다(§domain 표시 전용 경계).
const dayStringFromToday = (offset: number): string =>
  dayFromToday(offset).toISOString().slice(0, 10);

// 오늘(KST)로부터 `offset`일 떨어진 날의 KST `hhmm` 시각. 확정·제출·검수·접수·답변처럼
// **시각까지 의미가 있는 지난 일**에 쓴다 — daysAgo는 시딩한 시각을 그대로 물려받아
// 같은 날 안의 선후(확정 14:00 → 검토 17:00)를 지킬 수 없다.
const kstAt = (offset: number, hhmm: string): Date =>
  new Date(`${dayStringFromToday(offset)}T${hhmm}:00+09:00`);

// 이용일 `daysBefore`일 전 KST 10:00에 신청한 것으로. appliedAt은 @default(now())라
// 비워 두면 시딩 시각이 되어, 이용일이 지난 건이 「오늘 신청」으로 찍혀 신청 → 이용
// 순서가 뒤집힌다. **이용일이 지났거나 확정 시각이 있는 건에만** 쓴다 — 나머지는
// 오늘 신청한 것으로 둬도 앞뒤가 맞는다. 이용일은 UTC 자정(= KST 09:00)이라 1시간을 더한다.
const appliedBefore = (visit: Date, daysBefore: number): Date =>
  new Date(visit.getTime() - daysBefore * DAY_MS + 60 * 60 * 1000);

// dayFromToday 값을 본문용 「11월 8일」로. UTC 자정에 KST 날짜를 담은 값이라 UTC 게터로 읽는다.
const kstMonthDay = (date: Date): string => `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일`;

// 캠페인 신청기간 한 벌. `endsIn`이 신청 종료일의 오늘 기준 상대일이고, 나머지는 원래
// 시드가 갖고 있던 간격을 그대로 유지한다(발표는 종료 며칠 뒤, 콘텐츠 등록기간은 그 뒤).
//
// **endsIn이 음수면 그 캠페인은 「기간 만료」다** — status는 active인 채 공개 화면에서만
// 마감으로 보이는 파생 마감 상태이고, 어드민 목록에서 「모집 중」+「기간 만료」 뱃지가
// 함께 뜬다. 이 상태를 재현할 시드가 없으면 기능을 눈으로 확인할 방법이 없어 일부러
// 한 건 만들어 둔다(SEED_CMP_EVENT_ID).
//
// **지난 시나리오가 붙은 캠페인은 opensIn을 그 건들의 신청일보다 앞에 둔다**(TOUR -25,
// FOOD -28, PAID -35). 신청 시작이 신청일보다 늦으면 「모집 시작 전에 신청한」 건이 된다.
// 시작일만 당기므로 모집 중/마감 여부는 바뀌지 않는다.
function applicationWindow({
  opensIn,
  endsIn,
  announceAfter,
  contentAfter,
  contentDays,
}: {
  opensIn: number;
  endsIn: number;
  announceAfter: number;
  contentAfter: number;
  contentDays: number;
}) {
  return {
    applicationStartAt: dayFromToday(opensIn),
    applicationEndAt: dayFromToday(endsIn),
    announceAt: dayFromToday(endsIn + announceAfter),
    contentStartAt: dayFromToday(endsIn + contentAfter),
    contentEndAt: dayFromToday(endsIn + contentAfter + contentDays),
  };
}

// Lightweight DSL for seeding BlockNote bodies. Each campaign body below
// passes an array of these to buildBody() — no need to repeat the BlockNote
// schema scaffolding (id / textAlignment / textColor / backgroundColor) at
// every block. Image URLs use picsum.photos with stable seeds so the demo
// renders without depending on Supabase Storage content.
type SeedBlock =
  | { type: 'h2'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'p'; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'img'; url: string; caption?: string };

function buildBody(blocks: SeedBlock[]): Prisma.InputJsonValue {
  const baseProps = {
    textAlignment: 'left',
    textColor: 'default',
    backgroundColor: 'default',
  } as const;
  return blocks.map((b) => {
    const id = randomUUID();
    if (b.type === 'h2' || b.type === 'h3') {
      return {
        id,
        type: 'heading',
        props: { ...baseProps, level: b.type === 'h2' ? 2 : 3 },
        content: [{ type: 'text', text: b.text, styles: {} }],
        children: [],
      };
    }
    if (b.type === 'bullet') {
      return {
        id,
        type: 'bulletListItem',
        props: baseProps,
        content: [{ type: 'text', text: b.text, styles: {} }],
        children: [],
      };
    }
    if (b.type === 'img') {
      // NOT ...baseProps: the image block's schema declares no textColor, and
      // the server-side serializer throws on any prop the schema doesn't know
      // (see lib/blocknote-html.ts). Only spread props a block actually has.
      return {
        id,
        type: 'image',
        props: {
          textAlignment: baseProps.textAlignment,
          backgroundColor: baseProps.backgroundColor,
          url: b.url,
          caption: b.caption ?? '',
          previewWidth: 720,
          name: '',
          showPreview: true,
        },
        children: [],
      };
    }
    return {
      id,
      type: 'paragraph',
      props: baseProps,
      content: [{ type: 'text', text: b.text, styles: {} }],
      children: [],
    };
  });
}

function picsum(seed: string, w = 1200, h = 600): string {
  return `https://picsum.photos/seed/${seed}/${w}/${h}`;
}

// Shorthand builders for the 5 campaign body sections. They all delegate to
// buildBody() — kept here because seed bodies tend to be uniform (bullet lists
// or a single paragraph) and the verbose DSL would dominate the file.
function bullets(items: string[]): Prisma.InputJsonValue {
  return buildBody(items.map((text) => ({ type: 'bullet' as const, text })));
}
function paragraph(text: string): Prisma.InputJsonValue {
  return buildBody([{ type: 'p', text }]);
}

// Profiles
const SEED_ADMIN_ID = '00000000-0000-0000-0000-000000000001';

// Brands (10–19)
const SEED_BRAND_VINA_ID = '00000000-0000-0000-0000-000000000010';
const SEED_BRAND_HOIAN_ID = '00000000-0000-0000-0000-000000000011';
const SEED_BRAND_RESORT_ID = '00000000-0000-0000-0000-000000000012';
const SEED_BRAND_MEDIA_ID = '00000000-0000-0000-0000-000000000013';

// Influencers (20–29) — manner score distribution covers all 4 levels
// (excellent / good / normal / warning) for the demo.
const SEED_INF_MINJI_ID = '00000000-0000-0000-0000-000000000020';
const SEED_INF_SEOJUN_ID = '00000000-0000-0000-0000-000000000021';
const SEED_INF_JIEUN_ID = '00000000-0000-0000-0000-000000000022';
const SEED_INF_JIHO_ID = '00000000-0000-0000-0000-000000000023';

// Campaigns (100–199) — one per category plus a closed one so the demo
// touches every active surface. No pending_review seed: 입점사 영역이
// 1차 개편 동안 비활성이라 brand-submitted 캠페인은 발생하지 않음.
const SEED_CMP_TOUR_ID = '00000000-0000-0000-0000-000000000100';
const SEED_CMP_FOOD_ID = '00000000-0000-0000-0000-000000000101';
const SEED_CMP_HOTEL_ID = '00000000-0000-0000-0000-000000000103';
const SEED_CMP_PAID_ID = '00000000-0000-0000-0000-000000000104';
const SEED_CMP_EVENT_ID = '00000000-0000-0000-0000-000000000105';
const SEED_CMP_CLOSED_ID = '00000000-0000-0000-0000-000000000106';
// Round 2 additions — broadens the demo across 푸꾸옥, collectsApplicantTime,
// extra paid_article / vehicle / event cases.
const SEED_CMP_SPA_ID = '00000000-0000-0000-0000-000000000107';
const SEED_CMP_PAID_HOTEL_ID = '00000000-0000-0000-0000-000000000108';
const SEED_CMP_EVENT_NIGHT_ID = '00000000-0000-0000-0000-000000000109';
const SEED_CMP_VEHICLE_ID = '00000000-0000-0000-0000-000000000110';
// 원고료 지급 체험단·PRO (2026-11-27) — 체험 혜택에 원고료가 더해지는 캠페인.
// paidArticleFee가 있으면 곧 「지급」이다(paysManuscriptFee).
const SEED_CMP_FEE_SPA_ID = '00000000-0000-0000-0000-000000000111';
const SEED_CMP_FEE_PRO_ID = '00000000-0000-0000-0000-000000000112';

// Applications (200–299) — covers every status in the state machine.
const SEED_APP_TOUR_MINJI_PENDING = '00000000-0000-0000-0000-000000000200';
const SEED_APP_TOUR_SEOJUN_COMPLETED = '00000000-0000-0000-0000-000000000201';
const SEED_APP_FOOD_MINJI_IN_PROGRESS = '00000000-0000-0000-0000-000000000202';
const SEED_APP_FOOD_SEOJUN_AWAITING = '00000000-0000-0000-0000-000000000203';
const SEED_APP_FOOD_JIEUN_UNDER_REVIEW = '00000000-0000-0000-0000-000000000204';
const SEED_APP_HOTEL_MINJI_REJECTED_RC = '00000000-0000-0000-0000-000000000205';
const SEED_APP_PAID_JIEUN_SELECTED = '00000000-0000-0000-0000-000000000206';
// 기자단 흐름 전용 케이스 — 참여 확정 즉시 리턴 대기, 검수 통과 후 지급 대기.
const SEED_APP_PAID_SEOJUN_AWAITING = '00000000-0000-0000-0000-000000000230';
const SEED_APP_PAID_MINJI_COMPLETED = '00000000-0000-0000-0000-000000000231';
const SEED_APP_TOUR_JIHO_NO_SHOW = '00000000-0000-0000-0000-000000000207';
const SEED_APP_FOOD_JIHO_CANCELLED = '00000000-0000-0000-0000-000000000208';
const SEED_APP_HOTEL_SEOJUN_PENDING = '00000000-0000-0000-0000-000000000209';
const SEED_APP_EVENT_JIHO_REJECTED = '00000000-0000-0000-0000-000000000210';
// Round 2 — apps on the new campaigns. Mix of applicantTime usage and
// 성인/소아 combinations.
const SEED_APP_SPA_MINJI_PENDING = '00000000-0000-0000-0000-000000000211';
const SEED_APP_SPA_SEOJUN_SELECTED = '00000000-0000-0000-0000-000000000212';
const SEED_APP_PAID_HOTEL_JIEUN_PENDING = '00000000-0000-0000-0000-000000000213';
const SEED_APP_EVENT_NIGHT_MINJI_SELECTED = '00000000-0000-0000-0000-000000000214';
const SEED_APP_EVENT_NIGHT_JIHO_PENDING = '00000000-0000-0000-0000-000000000215';
const SEED_APP_VEHICLE_SEOJUN_SELECTED = '00000000-0000-0000-0000-000000000216';
const SEED_APP_VEHICLE_JIEUN_IN_PROGRESS = '00000000-0000-0000-0000-000000000217';
const SEED_APP_VEHICLE_MINJI_PENDING = '00000000-0000-0000-0000-000000000218';
// 확정정보 검토 단계 — 하위 상태 두 갈래를 모두 둔다. 상태 뱃지는 둘 다
// 「확정정보 검토중」이라, 재제출 요청 건이 없으면 그 화면을 볼 방법이 없다.
const SEED_APP_SPA_JIEUN_CONFIRM_REVIEW = '00000000-0000-0000-0000-000000000219';
const SEED_APP_SPA_JIHO_CONFIRM_REJECTED = '00000000-0000-0000-0000-000000000220';
// 원고료 지급 체험단 — 검수 뒤 지급 단계 두 갈래(제출 완료 / 지급 완료).
const SEED_APP_FEE_SPA_SEOJUN_COMPLETED = '00000000-0000-0000-0000-000000000221';
const SEED_APP_FEE_SPA_JIEUN_PAID = '00000000-0000-0000-0000-000000000222';

// Demo accounts (provisioned by pnpm db:bootstrap:accounts, looked up by
// email at seed time since their profile IDs are dynamic Supabase UUIDs).
// Static IDs are still used for the apps / RCs / inquiries themselves so
// the seed remains idempotent.
const SEED_DEMO_APP_TOUR_ID = '00000000-0000-0000-0000-000000000250';
const SEED_DEMO_APP_SPA_ID = '00000000-0000-0000-0000-000000000251';
const SEED_DEMO_APP_PAID_ID = '00000000-0000-0000-0000-000000000252';
const SEED_DEMO_RC_PAID_ID = '00000000-0000-0000-0000-000000000270';
// 원고료 지급 체험단·PRO를 데모 계정으로 확인하는 건(2026-11-30).
//  FEE_SPA(awaiting_return) → 원고료 배너·동의서·서류 3종·체험 사진 칸이 함께 보이는 제출 화면
//  FEE_PRO(completed)       → 「제출 완료」 뱃지·지급 준비 안내, 어드민 [지급 완료 처리]
const SEED_DEMO_APP_FEE_SPA_ID = '00000000-0000-0000-0000-000000000253';
const SEED_DEMO_APP_FEE_PRO_ID = '00000000-0000-0000-0000-000000000254';
const SEED_DEMO_RC_FEE_PRO_ID = '00000000-0000-0000-0000-000000000271';
// 변경 이력(600-699) / 리턴 지난 제출(700-799) — **데모 계정의 기자단 신청 한 건**에
// 몰아넣는다. 「이력」 창의 세 섹션(변경 이력 · 확정 정보 제출 기록 · 지난 제출 기록)이
// 모두 채워진 예시가 하나는 있어야 화면을 확인할 수 있다.
//
// 이 건에 몰아넣는 이유: 데모 계정은 캠페인당 끝나지 않은 신청을 한 건만 가질 수
// 있고(부분 유니크 applications_one_open_per_campaign_influencer — 같은 캠페인의 두 번째
// 행은 앞 건이 리턴 승인까지 끝난 재참여일 때만 생긴다), 확정 정보를 정의한 캠페인은
// 기자단·스파 둘뿐인데 스파 건은 「신청한」 탭(pending) 예시로 쓰이고 있다.
const SEED_DEMO_CHG_EDIT = '00000000-0000-0000-0000-000000000600';
const SEED_DEMO_CHG_CONFIRM_REJECT = '00000000-0000-0000-0000-000000000601';
const SEED_DEMO_CHG_CONFIRM_EDIT = '00000000-0000-0000-0000-000000000602';
const SEED_DEMO_CHG_CONFIRM_APPROVE = '00000000-0000-0000-0000-000000000603';
const SEED_DEMO_CHG_SCHEDULE_OK = '00000000-0000-0000-0000-000000000604';
const SEED_DEMO_CHG_SCHEDULE_NO = '00000000-0000-0000-0000-000000000605';
const SEED_DEMO_CHG_ADJUST = '00000000-0000-0000-0000-000000000606';
const SEED_DEMO_CHG_UNAVAILABLE = '00000000-0000-0000-0000-000000000607';
const SEED_DEMO_RCH_PAID_ID = '00000000-0000-0000-0000-000000000700';

const SEED_DEMO_INQ_PROGRESS_ID = '00000000-0000-0000-0000-000000000430';
const SEED_DEMO_INQ_ACCOUNT_ID = '00000000-0000-0000-0000-000000000431';

// Return contents (300–399)
const SEED_RC_TOUR_SEOJUN_APPROVED = '00000000-0000-0000-0000-000000000300';
const SEED_RC_FOOD_JIEUN_SUBMITTED = '00000000-0000-0000-0000-000000000301';
const SEED_RC_HOTEL_MINJI_REJECTED = '00000000-0000-0000-0000-000000000302';
const SEED_RC_PAID_MINJI_APPROVED = '00000000-0000-0000-0000-000000000303';
const SEED_RC_FEE_SPA_SEOJUN_APPROVED = '00000000-0000-0000-0000-000000000304';
const SEED_RC_FEE_SPA_JIEUN_APPROVED = '00000000-0000-0000-0000-000000000305';

// Blog ownership (500–599) — 소유권 인증 완료(이름 옆 초록 인증 뱃지)를 가진 계정.
const SEED_BLOGOWN_MINJI = '00000000-0000-0000-0000-000000000500';
const SEED_BLOGOWN_SEOJUN = '00000000-0000-0000-0000-000000000501';

async function upsertProfile(args: {
  id: string;
  email: string;
  name: string;
  role: Prisma.ProfileCreateInput['role'];
  // 하이픈 포함으로 적어도 되지만 저장은 항상 정규화된 형태(01012345678)다 —
  // 가입 경로(normalizePhone)와 같은 규칙이어야 어드민 연락처 검색이 맞아떨어진다.
  phone?: string;
}) {
  const phone = args.phone ? normalizePhone(args.phone) : undefined;
  return prisma.profile.upsert({
    where: { id: args.id },
    create: {
      id: args.id,
      email: args.email,
      name: args.name,
      role: args.role,
      phone,
      onboarded: true,
    },
    update: {
      email: args.email,
      name: args.name,
      role: args.role,
      phone,
      onboarded: true,
    },
  });
}

async function main() {
  console.log('Seeding profiles…');
  await upsertProfile({
    id: SEED_ADMIN_ID,
    email: 'admin@seed.dev',
    name: '운영자(시드)',
    role: 'admin',
  });
  await upsertProfile({
    id: SEED_BRAND_VINA_ID,
    // Same email as the demo brand account (src/lib/demo-accounts.ts), which
    // signs in as this brand.
    email: 'demo-brand@example.com',
    name: '데모 입점사 (비나투어스)',
    role: 'brand',
  });
  await upsertProfile({
    id: SEED_BRAND_HOIAN_ID,
    email: 'brand-hoian@seed.dev',
    name: '호이안 스파 담당자(시드)',
    role: 'brand',
  });
  await upsertProfile({
    id: SEED_BRAND_RESORT_ID,
    email: 'brand-resort@seed.dev',
    name: '다낭 리조트 담당자(시드)',
    role: 'brand',
  });
  await upsertProfile({
    id: SEED_BRAND_MEDIA_ID,
    email: 'brand-media@seed.dev',
    name: '시즌리뷰 미디어 담당자(시드)',
    role: 'brand',
  });
  await upsertProfile({
    id: SEED_INF_MINJI_ID,
    email: 'minji@seed.dev',
    name: '김민지(시드)',
    role: 'influencer',
    phone: '010-1234-5678',
  });
  await upsertProfile({
    id: SEED_INF_SEOJUN_ID,
    email: 'seojun@seed.dev',
    name: '박서준(시드)',
    role: 'influencer',
    phone: '010-2345-6789',
  });
  await upsertProfile({
    id: SEED_INF_JIEUN_ID,
    email: 'jieun@seed.dev',
    name: '이지은(시드)',
    role: 'influencer',
    phone: '010-3456-7890',
  });
  await upsertProfile({
    id: SEED_INF_JIHO_ID,
    email: 'jiho@seed.dev',
    name: '최지호(시드)',
    role: 'influencer',
    phone: '010-4567-8901',
  });

  console.log('Seeding brands…');
  await prisma.brand.upsert({
    where: { id: SEED_BRAND_VINA_ID },
    create: {
      id: SEED_BRAND_VINA_ID,
      businessName: '비나투어스(시드)',
      businessRegistrationNo: '123-45-67890',
      verified: true,
    },
    update: { verified: true },
  });
  await prisma.brand.upsert({
    where: { id: SEED_BRAND_HOIAN_ID },
    create: {
      id: SEED_BRAND_HOIAN_ID,
      businessName: '호이안 프리미엄 스파(시드)',
      verified: false,
    },
    update: { verified: false },
  });
  await prisma.brand.upsert({
    where: { id: SEED_BRAND_RESORT_ID },
    create: {
      id: SEED_BRAND_RESORT_ID,
      businessName: '다낭 오션뷰 리조트(시드)',
      businessRegistrationNo: '234-56-78901',
      verified: true,
    },
    update: { verified: true },
  });
  await prisma.brand.upsert({
    where: { id: SEED_BRAND_MEDIA_ID },
    create: {
      id: SEED_BRAND_MEDIA_ID,
      businessName: '시즌리뷰 미디어(시드)',
      businessRegistrationNo: '345-67-89012',
      verified: true,
    },
    update: { verified: true },
  });

  console.log('Seeding influencers…');
  await prisma.influencer.upsert({
    where: { id: SEED_INF_MINJI_ID },
    create: {
      id: SEED_INF_MINJI_ID,
      blogUrl: 'https://blog.naver.com/demo_minji_travel',
      instagramUrl: 'https://instagram.com/demo_minji_travel',
      blogVisitors: 250,
      blogIndex: 650,
      instagramFollowers: 3200,
      avgViews: 1500,
      mannerScore: 85,
    },
    update: { mannerScore: 85 },
  });
  await prisma.influencer.upsert({
    where: { id: SEED_INF_SEOJUN_ID },
    create: {
      id: SEED_INF_SEOJUN_ID,
      blogUrl: 'https://blog.naver.com/demo_seojun_vietnam',
      blogVisitors: 450,
      blogIndex: 820,
      mannerScore: 95,
    },
    update: { mannerScore: 95 },
  });
  await prisma.influencer.upsert({
    where: { id: SEED_INF_JIEUN_ID },
    create: {
      id: SEED_INF_JIEUN_ID,
      blogUrl: 'https://blog.naver.com/demo_jieun_life',
      instagramUrl: 'https://instagram.com/demo_jieun_daily',
      blogVisitors: 120,
      blogIndex: 480,
      instagramFollowers: 890,
      avgViews: 450,
      mannerScore: 72,
    },
    update: { mannerScore: 72 },
  });
  await prisma.influencer.upsert({
    where: { id: SEED_INF_JIHO_ID },
    create: {
      id: SEED_INF_JIHO_ID,
      blogUrl: 'https://blog.naver.com/demo_jiho_diary',
      blogVisitors: 80,
      blogIndex: 320,
      mannerScore: 45,
    },
    update: { mannerScore: 45 },
  });

  console.log('Seeding campaigns…');

  // The 5 rich-text bodies per campaign are declared up-front so both `create`
  // and `update` clauses receive identical content on re-seed (block IDs stay
  // stable within one seed run).
  const tourGuide = buildBody([
    { type: 'h2', text: '바나힐 골든 브릿지 체험' },
    {
      type: 'p',
      text: '다낭에서 가장 인기 있는 바나힐 골든 브릿지 1일 투어입니다. 케이블카로 정상에 올라 골든 브릿지와 알파인 코스터, 프렌치 빌리지까지 한번에 둘러볼 수 있습니다.',
    },
    { type: 'img', url: picsum('danang-banahills-bridge'), caption: '바나힐 골든 브릿지' },
    {
      type: 'p',
      text: '체험 후 7일 이내 블로그 후기 1건 + 인스타그램 피드 2장 이상을 업로드해주세요.',
    },
  ]);
  const foodGuide = buildBody([
    { type: 'h2', text: '해변가 정통 요리 5코스 디너' },
    {
      type: 'p',
      text: '나트랑 해변가 오션뷰 레스토랑에서 베트남 정통 요리 5코스 디너를 즐기는 체험단입니다.',
    },
    { type: 'img', url: picsum('nhatrang-food'), caption: '시그니처 디너 코스' },
    {
      type: 'p',
      text: '블로그 후기 1건 (고화질 사진 5장 이상) + 인스타그램 릴스 1건. 협찬 표기 의무.',
    },
  ]);
  const hotelGuide = buildBody([
    { type: 'h2', text: '미케 비치 5성급 오션뷰 1박 2일' },
    { type: 'img', url: picsum('danang-resort-pool'), caption: '메인 풀과 오션뷰' },
    {
      type: 'p',
      text: '상시 모집 캠페인입니다. 객실 인테리어·뷰 사진 5장 이상 + 조식·시설 사진 3장 이상, 체크아웃 후 10일 이내 블로그 포스팅을 부탁드립니다.',
    },
  ]);
  const paidGuide = buildBody([
    { type: 'h2', text: '나트랑 차량 투어 가이드 콘텐츠' },
    {
      type: 'p',
      text: '나트랑 시내·근교 차량 투어를 직접 다녀온 듯한 가이드 콘텐츠를 제작해주세요. 차량·기사·일정 정보 정확성이 중요합니다.',
    },
    { type: 'img', url: picsum('nhatrang-vehicle'), caption: '제공 사진 예시' },
    { type: 'p', text: '2,000자 이상 / 사진 10장 (사진은 별도 제공). 편당 원고료 30만원.' },
  ]);
  const eventGuide = buildBody([
    { type: 'h2', text: '나트랑 야시장 푸드 투어 (1회)' },
    {
      type: 'p',
      text: '나트랑 시내 야시장에서 현지 인기 메뉴 5종을 가이드와 함께 둘러보는 단발성 이벤트입니다.',
    },
    { type: 'img', url: picsum('nhatrang-night-market'), caption: '나트랑 야시장 풍경' },
    { type: 'p', text: '인스타그램 릴스 1편 (60초 이상) 제출. 협찬 표기 의무.' },
  ]);
  const closedGuide = buildBody([
    { type: 'h2', text: '다낭 시티투어 (마감 상태 예시)' },
    { type: 'p', text: '4월에 진행된 다낭 시내 1일 투어 캠페인. closed 상태 UI 시연용입니다.' },
    { type: 'img', url: picsum('danang-city-tour') },
  ]);

  // detail_image_urls는 세로로 긴 상세 이미지 여러 장 (2026-06-04 회의록). 배열 순서가
  // 곧 상세 페이지 노출 순서다.
  const detailImages = (seed: string, count = 1) =>
    Array.from({ length: count }, (_, i) => picsum(`${seed}-${i + 1}`, 800, 2000));

  // Same defaults the form seeds when admin picks each type — kept in sync via
  // noticeDefaultItems / *_NOTICE_DEFAULT_ITEMS in src/lib/domain/campaign.ts.
  // 유의사항은 2026-08-13부터 전 유형 공통 섹션이고 기본 문구만 유형별로 다르다.
  const sponsorshipNotice = bullets([...SPONSORSHIP_NOTICE_DEFAULT_ITEMS]);
  const paidArticleNotice = bullets([...PAID_ARTICLE_NOTICE_DEFAULT_ITEMS]);
  const eventNotice = bullets([...EVENT_NOTICE_DEFAULT_ITEMS]);

  await prisma.campaign.upsert({
    where: { id: SEED_CMP_TOUR_ID },
    create: {
      id: SEED_CMP_TOUR_ID,
      titleKo: '[시드] 다낭 바나힐 투어 체험단',
      campaignType: 'sponsorship',
      city: 'da_nang',
      theme: 'tour_ticket',
      introKo:
        '다낭의 대표 명소 바나힐 골든 브릿지 투어 체험단 모집. 케이블카 왕복권과 점심 식사가 포함됩니다.',
      businessNameKo: '비나투어스',
      isAlwaysOpen: false,
      // 모집 중 — 신청 종료까지 여유가 있는 기본 케이스.
      ...applicationWindow({
        opensIn: -25,
        endsIn: 12,
        announceAfter: 5,
        contentAfter: 6,
        contentDays: 14,
      }),
      thumbnailUrl: picsum('danang-banahills-thumb', 800, 600),
      detailImageUrls: detailImages('danang-banahills-detail'),
      totalSpots: 10,
      // 기준인원 = 신청 한 건에 무료로 제공되는 인원(성인+소아) 상한. 모집 인원과 축이
      // 다르다. 자사몰 링크 = 그 상한을 넘는 동행을 신청자가 직접 예약하는 주소.
      baseHeadcount: 4,
      storeUrl: 'https://vinatours.example.com/',
      spotsAvailable: 7,
      requirementsBodyKo: bullets(['블로그 일방문자수 100명 이상', '여행 카테고리 블로그']),
      benefitsBodyKo: bullets([
        '케이블카 왕복권 (스카이 라인)',
        '뷔페식 점심 식사',
        '호텔 픽업·드롭 차량 (다낭 시내 한정)',
        '한국어 가능 가이드 동행',
      ]),
      contentGuideBodyKo: tourGuide,
      requiredKeywords: ['다낭 바나힐', '바나힐 골든브릿지'],
      requiredHashtags: ['캠페인허브', '다낭여행', '바나힐', '골든브릿지'],
      linksBodyKo: bullets(['https://banahills.example.com', 'https://danang-tour.example.com']),
      noticeBodyKo: sponsorshipNotice,
      status: 'active',
      brandId: SEED_BRAND_VINA_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -25,
        endsIn: 12,
        announceAfter: 5,
        contentAfter: 6,
        contentDays: 14,
      }),

      spotsAvailable: 7,
      status: 'active',
      contentGuideBodyKo: tourGuide,
      noticeBodyKo: sponsorshipNotice,
    },
  });
  await prisma.campaign.upsert({
    where: { id: SEED_CMP_FOOD_ID },
    create: {
      id: SEED_CMP_FOOD_ID,
      titleKo: '[시드] 나트랑 해변가 정통 요리 5코스 디너 체험단',
      campaignType: 'sponsorship',
      city: 'nha_trang',
      theme: 'food',
      // 지도 표시 경로를 실제로 밟아 보기 위한 시드 1건. showMap과 mapQuery가 둘 다
      // 있어야 렌더된다(buildMapEmbedSrc) — API 키가 없으면 조용히 생략된다.
      showMap: true,
      mapQuery: 'ChIJ0T2NLikpdTERKxE8d61aX_E',
      introKo: '나트랑 해변가 오션뷰 레스토랑에서 정통 요리 5코스 디너 풀코스 체험.',
      businessNameKo: '나트랑 오션뷰 다이닝',
      isAlwaysOpen: false,
      // 모집 중 — 신청기간이 가장 긴 케이스.
      ...applicationWindow({
        opensIn: -28,
        endsIn: 25,
        announceAfter: 5,
        contentAfter: 6,
        contentDays: 15,
      }),
      thumbnailUrl: picsum('nhatrang-food-thumb', 800, 600),
      // 여러 장 스택 렌더를 확인하려고 이 캠페인만 3장으로 둔다.
      detailImageUrls: detailImages('nhatrang-food-detail', 3),
      totalSpots: 5,
      baseHeadcount: 4,
      storeUrl: 'https://vinatours.example.com/',
      // FOOD has 3 occupying apps (MINJI_IN_PROGRESS / SEOJUN_AWAITING / JIEUN_UNDER_REVIEW)
      spotsAvailable: 2,
      requirementsBodyKo: bullets(['블로그 일방문자수 50명 이상', '음식·여행 카테고리 블로그']),
      benefitsBodyKo: bullets(['5코스 디너 1인', '웰컴 드링크', '호텔 픽업·드롭']),
      contentGuideBodyKo: foodGuide,
      requiredKeywords: ['나트랑 맛집', '나트랑 디너'],
      requiredHashtags: ['나트랑맛집', '나트랑디너', '캠페인허브협찬'],
      linksBodyKo: bullets(['https://hoian-spa.example.com']),
      noticeBodyKo: sponsorshipNotice,
      status: 'active',
      brandId: SEED_BRAND_HOIAN_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -28,
        endsIn: 25,
        announceAfter: 5,
        contentAfter: 6,
        contentDays: 15,
      }),

      theme: 'food',
      spotsAvailable: 2,
      status: 'active',
      contentGuideBodyKo: foodGuide,
      noticeBodyKo: sponsorshipNotice,
      showMap: true,
      mapQuery: 'ChIJ0T2NLikpdTERKxE8d61aX_E',
    },
  });
  await prisma.campaign.upsert({
    where: { id: SEED_CMP_HOTEL_ID },
    create: {
      id: SEED_CMP_HOTEL_ID,
      titleKo: '[시드] 다낭 오션뷰 리조트 1박 2일 (상시모집)',
      campaignType: 'sponsorship',
      city: 'da_nang',
      theme: 'accommodation',
      introKo:
        '미케 비치 인근 5성급 리조트 1박. 조식 포함, 객실 사진·리뷰 1건 작성 조건. 상시 모집.',
      businessNameKo: '다낭 오션뷰 리조트',
      isAlwaysOpen: true,
      thumbnailUrl: picsum('danang-resort-thumb', 800, 600),
      detailImageUrls: detailImages('danang-resort-detail'),
      totalSpots: 6,
      baseHeadcount: 2,
      storeUrl: 'https://vinatours.example.com/',
      // HOTEL has 1 occupying app (MINJI awaiting_return RC-rejected)
      spotsAvailable: 5,
      requirementsBodyKo: bullets(['인스타 팔로워 1,000명 이상', '호텔·여행 콘텐츠 경험']),
      benefitsBodyKo: bullets(['오션뷰 디럭스 룸 1박', '조식 뷔페 2인', '풀 무료 사용']),
      contentGuideBodyKo: hotelGuide,
      requiredKeywords: ['다낭 오션뷰 리조트', '미케비치 숙소'],
      requiredHashtags: ['다낭리조트', '오션뷰', '미케비치'],
      linksBodyKo: bullets(['https://oceanview-resort.example.com']),
      noticeBodyKo: sponsorshipNotice,
      status: 'active',
      brandId: SEED_BRAND_RESORT_ID,
    },
    update: {
      spotsAvailable: 5,
      status: 'active',
      contentGuideBodyKo: hotelGuide,
      noticeBodyKo: sponsorshipNotice,
    },
  });
  await prisma.campaign.upsert({
    where: { id: SEED_CMP_PAID_ID },
    create: {
      id: SEED_CMP_PAID_ID,
      titleKo: '[시드] 나트랑 차량 투어 원고 기고',
      campaignType: 'paid_article',
      // 상단 노출형 — 리턴 제출 시 서류 3종 + 상단 노출 캡쳐를 받는다.
      paidArticleKind: 'top_exposure',
      city: 'nha_trang',
      theme: 'vehicle',
      introKo: '사진은 별도 제공. 신분증·통장사본 업로드 + 개인정보 활용 동의 필요.',
      businessNameKo: '시즌리뷰 미디어',
      isAlwaysOpen: false,
      // 모집 중 — 마감까지 일주일.
      ...applicationWindow({
        opensIn: -35,
        endsIn: 7,
        announceAfter: 5,
        contentAfter: 6,
        contentDays: 14,
      }),
      thumbnailUrl: picsum('nhatrang-vehicle-thumb', 800, 600),
      detailImageUrls: detailImages('nhatrang-vehicle-detail'),
      totalSpots: 3,
      // 기자단은 인원을 받지 않으므로 기준인원·자사몰 링크를 **일부러 비운다**
      // (paidArticleFee가 기자단에만 있는 것의 반대편).
      // PAID has 1 occupying app (JIEUN_SELECTED) + demo influencer's completed app
      spotsAvailable: 1,
      requirementsBodyKo: bullets(['여행 분야 글쓰기 경력', '한글 맞춤법 자율 검수 가능']),
      // 금액은 본문 bullet이 아니라 paidArticleFee 컬럼이 근거다 — 상세 페이지에서
      // 원고료 섹션 본문 위에 한 줄로 얹히고, 선정 알림톡 치환에도 이 값을 쓴다.
      paidArticleFee: 300_000,
      benefitsBodyKo: bullets(['사진 10장 제공', '저작권 공동 보유']),
      contentGuideBodyKo: paidGuide,
      contentGuideSummaryKo: '2,000자 이상 + 제공 사진 10장 전부 삽입 + 지정 키워드 3개 포함',
      noticeBodyKo: paidArticleNotice,
      // 관리자 정의 추가 필드 예시 — 렌더 경로(사이드바 stat 하단 / 본문 섹션 하단)를
      // 실제로 밟아 보기 위한 시드다. 저장 형태에 id는 없다(표시 전용).
      extraSchedules: [
        {
          kind: 'range',
          label: { ko: '자료 전달 기간', en: 'Material handover' },
          // 콘텐츠 등록 시작일(= 종료 +6일)에 맞춰 상대일로 잡는다.
          startAt: dayStringFromToday(13),
          endAt: dayStringFromToday(17),
        },
        { kind: 'single', label: { ko: '1차 초안 확인일' }, date: dayStringFromToday(21) },
      ],
      extraSections: [
        {
          kind: 'textarea',
          label: { ko: '참고 자료' },
          value: {
            ko: '차량 스펙표와 코스 지도는 전달 드리는 압축 파일에 포함되어 있습니다.\n사진은 원본 그대로 사용해 주세요.',
          },
        },
        {
          kind: 'text',
          label: { ko: '문의 담당' },
          value: { ko: '콘텐츠팀 (평일 10:00~18:00)' },
        },
      ],
      // 신청 폼 커스텀 예시 — 정의에 **안정적인 id가 있다**(답변이 이 id로 붙는다).
      // 시드에서는 결정적 문자열을 쓴다: 재시드해도 기존 답변과의 연결이 유지된다.
      extraApplicationFields: [
        {
          id: 'seed-paid-blog-topic',
          kind: 'text',
          label: { ko: '주로 다루는 블로그 주제', en: 'Main blog topics' },
          description: { ko: '여행·맛집 등 자유롭게 적어주세요.' },
          required: true,
        },
        {
          id: 'seed-paid-writing-slot',
          kind: 'select',
          label: { ko: '집필 가능 시간대', en: 'Available writing time' },
          required: true,
          options: [
            { ko: '평일 낮', en: 'Weekday daytime' },
            { ko: '평일 저녁', en: 'Weekday evening' },
            { ko: '주말', en: 'Weekend' },
          ],
        },
        {
          id: 'seed-paid-unavailable',
          kind: 'date_range',
          label: { ko: '집필이 어려운 기간' },
          description: { ko: '휴가 등으로 작업이 어려운 기간이 있으면 알려주세요.' },
          required: false,
        },
      ],
      // 확정 시 받을 정보 — 신청 단계에서 물으면 선정되지도 않을 사람에게 개인정보를
      // 요구하게 되는 값들이다. 정의 형태는 신청 추가 필드와 완전히 같다(file kind 포함).
      extraConfirmationFields: [
        {
          id: 'seed-paid-confirm-address',
          kind: 'text',
          label: { ko: '원고료 정산용 주소', en: 'Address for payment' },
          description: { ko: '세금계산서 발행에 사용됩니다.' },
          required: true,
        },
        {
          id: 'seed-paid-confirm-license',
          kind: 'file',
          label: { ko: '사업자등록증 사본' },
          description: { ko: '사업소득 신고가 필요한 경우에만 올려주세요.' },
          required: false,
          maxFiles: 2,
        },
      ],
      requiredKeywords: ['나트랑 차량 투어'],
      requiredHashtags: ['나트랑차량투어', '원고기고', '캠페인허브미디어'],
      linksBodyKo: bullets(['https://seasonreview.example.com/guide']),
      status: 'active',
      brandId: SEED_BRAND_MEDIA_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -35,
        endsIn: 7,
        announceAfter: 5,
        contentAfter: 6,
        contentDays: 14,
      }),

      spotsAvailable: 1,
      status: 'active',
      contentGuideBodyKo: paidGuide,
      noticeBodyKo: paidArticleNotice,
      extraSchedules: [
        {
          kind: 'range',
          label: { ko: '자료 전달 기간', en: 'Material handover' },
          // 콘텐츠 등록 시작일(= 종료 +6일)에 맞춰 상대일로 잡는다.
          startAt: dayStringFromToday(13),
          endAt: dayStringFromToday(17),
        },
        { kind: 'single', label: { ko: '1차 초안 확인일' }, date: dayStringFromToday(21) },
      ],
      extraSections: [
        {
          kind: 'textarea',
          label: { ko: '참고 자료' },
          value: {
            ko: '차량 스펙표와 코스 지도는 전달 드리는 압축 파일에 포함되어 있습니다.\n사진은 원본 그대로 사용해 주세요.',
          },
        },
        { kind: 'text', label: { ko: '문의 담당' }, value: { ko: '콘텐츠팀 (평일 10:00~18:00)' } },
      ],
      // 신청 폼 커스텀 예시 — 정의에 **안정적인 id가 있다**(답변이 이 id로 붙는다).
      // 시드에서는 결정적 문자열을 쓴다: 재시드해도 기존 답변과의 연결이 유지된다.
      extraApplicationFields: [
        {
          id: 'seed-paid-blog-topic',
          kind: 'text',
          label: { ko: '주로 다루는 블로그 주제', en: 'Main blog topics' },
          description: { ko: '여행·맛집 등 자유롭게 적어주세요.' },
          required: true,
        },
        {
          id: 'seed-paid-writing-slot',
          kind: 'select',
          label: { ko: '집필 가능 시간대', en: 'Available writing time' },
          required: true,
          options: [
            { ko: '평일 낮', en: 'Weekday daytime' },
            { ko: '평일 저녁', en: 'Weekday evening' },
            { ko: '주말', en: 'Weekend' },
          ],
        },
        {
          id: 'seed-paid-unavailable',
          kind: 'date_range',
          label: { ko: '집필이 어려운 기간' },
          description: { ko: '휴가 등으로 작업이 어려운 기간이 있으면 알려주세요.' },
          required: false,
        },
      ],
      // 확정 시 받을 정보 — 신청 단계에서 물으면 선정되지도 않을 사람에게 개인정보를
      // 요구하게 되는 값들이다. 정의 형태는 신청 추가 필드와 완전히 같다(file kind 포함).
      extraConfirmationFields: [
        {
          id: 'seed-paid-confirm-address',
          kind: 'text',
          label: { ko: '원고료 정산용 주소', en: 'Address for payment' },
          description: { ko: '세금계산서 발행에 사용됩니다.' },
          required: true,
        },
        {
          id: 'seed-paid-confirm-license',
          kind: 'file',
          label: { ko: '사업자등록증 사본' },
          description: { ko: '사업소득 신고가 필요한 경우에만 올려주세요.' },
          required: false,
          maxFiles: 2,
        },
      ],
      paidArticleKind: 'top_exposure',
      paidArticleFee: 300_000,
      contentGuideSummaryKo: '2,000자 이상 + 제공 사진 10장 전부 삽입 + 지정 키워드 3개 포함',
    },
  });
  await prisma.campaign.upsert({
    where: { id: SEED_CMP_EVENT_ID },
    create: {
      id: SEED_CMP_EVENT_ID,
      titleKo: '[시드] 나트랑 야시장 단발성 푸드투어',
      campaignType: 'event',
      noticeBodyKo: eventNotice,
      city: 'nha_trang',
      theme: 'food',
      introKo: '5월 마지막 주 야시장 푸드투어 1회 진행. 인스타 릴스 1편 업로드.',
      businessNameKo: '비나투어스',
      isAlwaysOpen: false,
      // **기간 만료** — status는 active인데 신청 종료일이 지나 공개 화면에서만
      // 마감으로 보이는 파생 마감 케이스. 이 상태를 재현할 시드가 없으면 목록의
      // 흑백 카드·「마감」 뱃지와 어드민의 「기간 만료」 뱃지를 확인할 수 없다.
      ...applicationWindow({
        opensIn: -30,
        endsIn: -3,
        announceAfter: 1,
        contentAfter: 2,
        contentDays: 6,
      }),
      thumbnailUrl: picsum('nhatrang-night-thumb', 800, 600),
      detailImageUrls: detailImages('nhatrang-night-detail'),
      totalSpots: 4,
      baseHeadcount: 4,
      storeUrl: 'https://vinatours.example.com/',
      spotsAvailable: 4,
      requirementsBodyKo: bullets(['인스타 릴스 평균 조회 1,000회 이상']),
      benefitsBodyKo: bullets(['야시장 5종 시식', '음료 1잔', '가이드 동행']),
      contentGuideBodyKo: eventGuide,
      requiredKeywords: ['나트랑 야시장', '나트랑 푸드투어'],
      requiredHashtags: ['나트랑야시장', '푸드투어', '캠페인허브이벤트'],
      linksBodyKo: bullets(['https://nhatrang-event.example.com']),
      status: 'active',
      brandId: SEED_BRAND_VINA_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -30,
        endsIn: -3,
        announceAfter: 1,
        contentAfter: 2,
        contentDays: 6,
      }),
      theme: 'food',
      spotsAvailable: 4,
      status: 'active',
      contentGuideBodyKo: eventGuide,
    },
  });
  await prisma.campaign.upsert({
    where: { id: SEED_CMP_CLOSED_ID },
    create: {
      id: SEED_CMP_CLOSED_ID,
      // 신청기간이 상대일이 되어 「4월」 같은 절대 월 표기는 제목과 날짜가 어긋난다.
      titleKo: '[시드] (수동 마감) 다낭 시티투어',
      campaignType: 'sponsorship',
      city: 'da_nang',
      theme: 'tour_ticket',
      introKo: '이미 마감된 캠페인. 마감 상태 UI 시연용입니다.',
      businessNameKo: '비나투어스',
      isAlwaysOpen: false,
      // 수동 마감(status: 'closed') — 날짜도 한참 지난 종료 건.
      ...applicationWindow({
        opensIn: -60,
        endsIn: -35,
        announceAfter: 5,
        contentAfter: 6,
        contentDays: 14,
      }),
      thumbnailUrl: picsum('danang-city-thumb', 800, 600),
      detailImageUrls: detailImages('danang-city-detail'),
      totalSpots: 8,
      baseHeadcount: 2,
      storeUrl: 'https://vinatours.example.com/',
      spotsAvailable: 8,
      requirementsBodyKo: bullets(['블로그 운영']),
      benefitsBodyKo: paragraph('시티투어 1일권 제공'),
      contentGuideBodyKo: closedGuide,
      requiredKeywords: ['다낭 시티투어'],
      requiredHashtags: ['다낭시티투어'],
      linksBodyKo: paragraph('관련 링크 없음'),
      noticeBodyKo: sponsorshipNotice,
      status: 'closed',
      brandId: SEED_BRAND_VINA_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -60,
        endsIn: -35,
        announceAfter: 5,
        contentAfter: 6,
        contentDays: 14,
      }),

      status: 'closed',
      titleKo: '[시드] (수동 마감) 다낭 시티투어',
      spotsAvailable: 8,
      contentGuideBodyKo: closedGuide,
      noticeBodyKo: sponsorshipNotice,
    },
  });

  // Round-2 additions — broader coverage:
  //   - SPA: 푸꾸옥 (커버되지 않던 도시) + collectsApplicantTime
  //   - PAID_HOTEL: paid_article + 다낭 + accommodation 조합
  //   - EVENT_NIGHT: 이벤트 + collectsApplicantTime
  //   - VEHICLE: 다른 인플루언서가 진행 중인 차량 캠페인
  const spaGuide = buildBody([
    { type: 'h2', text: '푸꾸옥 시그니처 스파 90분' },
    { type: 'p', text: '5성급 호텔 시그니처 스파 90분 + 웰컴 드링크.' },
    { type: 'img', url: picsum('phuquoc-spa'), caption: '시그니처 트리트먼트' },
    { type: 'p', text: '예약 시간은 신청 시 입력해주세요. 변경은 1:1 문의로 요청.' },
  ]);
  const paidHotelGuide = buildBody([
    { type: 'h2', text: '다낭 부티크 호텔 원고 기고' },
    { type: 'p', text: '다낭 시내 부티크 호텔 4곳 비교 원고. 제공 사진 + 직접 촬영본 혼합.' },
    { type: 'img', url: picsum('danang-boutique-hotel'), caption: '대표 객실' },
    { type: 'p', text: '편당 원고료 25만원. 사진은 공동 사용권 협의.' },
  ]);
  const eventNightGuide = buildBody([
    { type: 'h2', text: '바나힐 야간 라이트 페스타 (1회)' },
    { type: 'p', text: '바나힐 6월 한정 야간 라이트 페스타에 가이드와 함께 입장.' },
    { type: 'img', url: picsum('danang-banahills-night'), caption: '라이트 페스타' },
    { type: 'p', text: '예약 시간(19:00 / 19:30 / 20:00) 중 신청 시 선택.' },
  ]);
  const vehicleGuide = buildBody([
    { type: 'h2', text: '나트랑 1일 프라이빗 차량 투어' },
    { type: 'p', text: '나트랑 시내·근교 9시간 프라이빗 차량 + 한국어 가이드.' },
    { type: 'img', url: picsum('nhatrang-vehicle-private'), caption: '제공 차량' },
    { type: 'p', text: '4명까지 탑승 가능 (성인+소아 합산).' },
  ]);

  await prisma.campaign.upsert({
    where: { id: SEED_CMP_SPA_ID },
    create: {
      id: SEED_CMP_SPA_ID,
      titleKo: '[시드] 푸꾸옥 시그니처 스파 90분 체험단',
      campaignType: 'sponsorship',
      city: 'phu_quoc',
      theme: 'massage',
      introKo: '5성급 호텔 시그니처 스파 90분 + 웰컴 드링크. 신청 시 예약 시간까지 함께 받습니다.',
      businessNameKo: '푸꾸옥 시그니처 스파',
      isAlwaysOpen: false,
      // 모집 중.
      ...applicationWindow({
        opensIn: -7,
        endsIn: 18,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 22,
      }),
      thumbnailUrl: picsum('phuquoc-spa-thumb', 800, 600),
      detailImageUrls: detailImages('phuquoc-spa-detail'),
      totalSpots: 4,
      baseHeadcount: 2,
      storeUrl: 'https://vinatours.example.com/',
      // SPA has SEOJUN_SELECTED occupying (demo influencer is pending only)
      spotsAvailable: 3,
      collectsApplicantTime: true,
      requirementsBodyKo: bullets(['인스타 팔로워 500명 이상', '여행·웰니스 콘텐츠 경험']),
      benefitsBodyKo: bullets(['시그니처 스파 90분', '웰컴 드링크', '호텔 픽업 (시내 한정)']),
      contentGuideBodyKo: spaGuide,
      requiredKeywords: ['푸꾸옥 스파', '푸꾸옥 마사지'],
      requiredHashtags: ['푸꾸옥스파', '캠페인허브협찬', '베트남여행'],
      linksBodyKo: bullets(['https://phuquoc-spa.example.com']),
      noticeBodyKo: sponsorshipNotice,
      // 확정정보 검토 단계를 **체험 흐름에서도** 눌러볼 수 있게 하는 유일한 시드.
      // 기자단(SEED_CMP_PAID_ID)에도 확정정보가 있지만 그쪽은 승인이 리턴 대기로
      // 착지해 두 흐름의 결과가 다르다.
      extraConfirmationFields: [
        {
          id: 'seed-spa-confirm-name',
          kind: 'text',
          label: { ko: '예약자 실명', en: 'Reservation name' },
          description: { ko: '현지 스파 예약자 명단에 올릴 이름입니다.' },
          required: true,
        },
        {
          id: 'seed-spa-confirm-hotel',
          kind: 'text',
          label: { ko: '숙소명 (픽업용)', en: 'Hotel name' },
          description: { ko: '시내 한정 픽업 가능 여부를 확인합니다.' },
          required: true,
        },
      ],
      status: 'active',
      brandId: SEED_BRAND_HOIAN_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -7,
        endsIn: 18,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 22,
      }),

      theme: 'massage',
      spotsAvailable: 3,
      status: 'active',
      collectsApplicantTime: true,
      contentGuideBodyKo: spaGuide,
      noticeBodyKo: sponsorshipNotice,
      extraConfirmationFields: [
        {
          id: 'seed-spa-confirm-name',
          kind: 'text',
          label: { ko: '예약자 실명', en: 'Reservation name' },
          description: { ko: '현지 스파 예약자 명단에 올릴 이름입니다.' },
          required: true,
        },
        {
          id: 'seed-spa-confirm-hotel',
          kind: 'text',
          label: { ko: '숙소명 (픽업용)', en: 'Hotel name' },
          description: { ko: '시내 한정 픽업 가능 여부를 확인합니다.' },
          required: true,
        },
      ],
    },
  });

  await prisma.campaign.upsert({
    where: { id: SEED_CMP_PAID_HOTEL_ID },
    create: {
      id: SEED_CMP_PAID_HOTEL_ID,
      titleKo: '[시드] 다낭 부티크 호텔 4곳 비교 원고',
      campaignType: 'paid_article',
      // 단순 업로드형 — 서류 3종만 받고 상단 노출 캡쳐는 요구하지 않는다.
      // (두 종류를 모두 시드에 두어 리턴 제출 분기를 눌러볼 수 있게 한다.)
      paidArticleKind: 'simple',
      city: 'da_nang',
      theme: 'accommodation',
      introKo:
        '다낭 시내 부티크 호텔 4곳을 직접 다녀온 듯한 비교 원고를 제작합니다. 사진 일부 제공.',
      businessNameKo: '시즌리뷰 미디어',
      isAlwaysOpen: false,
      // 모집 중 — 마감 임박(며칠 남음). 「마감일 빠른 순」 정렬 상단에 온다.
      ...applicationWindow({
        opensIn: -25,
        endsIn: 3,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 16,
      }),
      thumbnailUrl: picsum('danang-boutique-thumb', 800, 600),
      detailImageUrls: detailImages('danang-boutique-detail'),
      totalSpots: 2,
      // 기자단은 인원을 받지 않으므로 기준인원·자사몰 링크를 **일부러 비운다**
      // (paidArticleFee가 기자단에만 있는 것의 반대편).
      spotsAvailable: 2,
      requirementsBodyKo: bullets(['여행 분야 글쓰기 경력 2년 이상', '호텔 분야 원고 경험 우대']),
      paidArticleFee: 250_000,
      benefitsBodyKo: bullets(['사진 30장 제공', '저작권 공동 보유']),
      contentGuideBodyKo: paidHotelGuide,
      contentGuideSummaryKo: '호텔 4곳 각 500자 이상 + 비교표 1개 + 지정 키워드 3개 포함',
      noticeBodyKo: paidArticleNotice,
      requiredKeywords: ['다낭 호텔 추천', '다낭 부티크 호텔'],
      requiredHashtags: ['다낭호텔추천', '부티크호텔', '원고기고'],
      linksBodyKo: bullets(['https://seasonreview.example.com/danang-hotels']),
      status: 'active',
      brandId: SEED_BRAND_MEDIA_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -25,
        endsIn: 3,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 16,
      }),

      spotsAvailable: 2,
      status: 'active',
      contentGuideBodyKo: paidHotelGuide,
      noticeBodyKo: paidArticleNotice,
      paidArticleKind: 'simple',
      paidArticleFee: 250_000,
      contentGuideSummaryKo: '호텔 4곳 각 500자 이상 + 비교표 1개 + 지정 키워드 3개 포함',
    },
  });

  await prisma.campaign.upsert({
    where: { id: SEED_CMP_EVENT_NIGHT_ID },
    create: {
      id: SEED_CMP_EVENT_NIGHT_ID,
      titleKo: '[시드] 다낭 바나힐 야간 라이트 페스타 (1회)',
      campaignType: 'event',
      noticeBodyKo: eventNotice,
      city: 'da_nang',
      theme: 'tour_ticket',
      introKo: '6월 한정 바나힐 야간 라이트 페스타 1회 참가. 예약 시간 선택 가능.',
      businessNameKo: '비나투어스',
      isAlwaysOpen: false,
      // 모집 중 — 신청 종료일이 가장 멀다(최신순/마감일순 차이를 드러낸다).
      ...applicationWindow({
        opensIn: -5,
        endsIn: 40,
        announceAfter: 2,
        contentAfter: 3,
        contentDays: 12,
      }),
      thumbnailUrl: picsum('danang-banahills-night-thumb', 800, 600),
      detailImageUrls: detailImages('danang-banahills-night-detail'),
      totalSpots: 6,
      baseHeadcount: 4,
      storeUrl: 'https://vinatours.example.com/',
      // EVENT_NIGHT has MINJI selected occupying
      spotsAvailable: 5,
      collectsApplicantTime: true,
      requirementsBodyKo: bullets(['인스타 릴스 평균 조회 500회 이상']),
      benefitsBodyKo: bullets(['바나힐 야간 입장권', '간식 + 음료', '한국어 가이드 동행']),
      contentGuideBodyKo: eventNightGuide,
      requiredKeywords: ['다낭 바나힐 야간'],
      requiredHashtags: ['다낭바나힐', '야간라이트페스타', '캠페인허브이벤트'],
      linksBodyKo: bullets(['https://banahills-night.example.com']),
      status: 'active',
      brandId: SEED_BRAND_VINA_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -5,
        endsIn: 40,
        announceAfter: 2,
        contentAfter: 3,
        contentDays: 12,
      }),

      spotsAvailable: 5,
      status: 'active',
      collectsApplicantTime: true,
      contentGuideBodyKo: eventNightGuide,
    },
  });

  await prisma.campaign.upsert({
    where: { id: SEED_CMP_VEHICLE_ID },
    create: {
      id: SEED_CMP_VEHICLE_ID,
      titleKo: '[시드] 나트랑 1일 프라이빗 차량 투어 체험단',
      campaignType: 'sponsorship',
      city: 'nha_trang',
      theme: 'vehicle',
      introKo: '나트랑 시내·근교 9시간 프라이빗 차량 + 한국어 가이드 동행 1일 투어.',
      businessNameKo: '비나투어스',
      isAlwaysOpen: false,
      // 모집 중.
      ...applicationWindow({
        opensIn: -18,
        endsIn: 30,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 16,
      }),
      thumbnailUrl: picsum('nhatrang-vehicle-tour-thumb', 800, 600),
      detailImageUrls: detailImages('nhatrang-vehicle-tour-detail'),
      totalSpots: 3,
      baseHeadcount: 4,
      storeUrl: 'https://vinatours.example.com/',
      // VEHICLE has SEOJUN_SELECTED + JIEUN_IN_PROGRESS occupying
      spotsAvailable: 1,
      requirementsBodyKo: bullets(['블로그 일방문자수 100명 이상', '여행·차량 콘텐츠 우대']),
      benefitsBodyKo: bullets(['9시간 차량 + 한국어 가이드', '입장료 일부 포함', '4명까지 탑승']),
      contentGuideBodyKo: vehicleGuide,
      requiredKeywords: ['나트랑 프라이빗 투어'],
      requiredHashtags: ['나트랑차량', '프라이빗투어', '캠페인허브협찬'],
      linksBodyKo: bullets(['https://nhatrang-vehicle.example.com']),
      noticeBodyKo: sponsorshipNotice,
      status: 'active',
      brandId: SEED_BRAND_VINA_ID,
    },
    update: {
      // 신청기간은 create에만 두면 이미 만들어진 개발 DB가 재시딩으로
      // 고쳐지지 않는다 — 상대일이라 매번 오늘 기준으로 다시 써 줘야 한다.
      ...applicationWindow({
        opensIn: -18,
        endsIn: 30,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 16,
      }),

      spotsAvailable: 1,
      status: 'active',
      contentGuideBodyKo: vehicleGuide,
      noticeBodyKo: sponsorshipNotice,
    },
  });

  // 원고료 지급 체험단 — 참여 흐름은 체험단 그대로이고, 리턴 제출 때 정산 서류
  // 3종을 받으며, 검수 승인 뒤 「제출 완료 → 지급 완료」 단계가 붙는다.
  const feeSpaGuide = buildBody([
    { type: 'h2', text: '나트랑 오션뷰 스파 2인 패키지 + 원고료' },
    {
      type: 'p',
      text: '스파 2인 패키지를 직접 체험한 뒤 후기를 작성해주세요. 체험 혜택과 별도로 원고료가 지급됩니다.',
    },
    { type: 'img', url: picsum('nhatrang-fee-spa'), caption: '오션뷰 트리트먼트 룸' },
    {
      type: 'p',
      text: '블로그 후기 1건 (사진 10장 이상). 원고료 지급을 위해 리턴 제출 때 정산 서류 3종이 필요합니다.',
    },
  ]);
  await prisma.campaign.upsert({
    where: { id: SEED_CMP_FEE_SPA_ID },
    create: {
      id: SEED_CMP_FEE_SPA_ID,
      titleKo: '[시드] 나트랑 오션뷰 스파 2인 체험단 (원고료 지급)',
      campaignType: 'sponsorship',
      city: 'nha_trang',
      theme: 'massage',
      introKo: '나트랑 오션뷰 스파 2인 패키지 체험 + 원고료 200,000원 지급.',
      businessNameKo: '나트랑 오션 스파',
      isAlwaysOpen: false,
      ...applicationWindow({
        opensIn: -10,
        endsIn: 20,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 14,
      }),
      thumbnailUrl: picsum('nhatrang-fee-spa-thumb', 800, 600),
      detailImageUrls: detailImages('nhatrang-fee-spa-detail'),
      totalSpots: 5,
      baseHeadcount: 2,
      // FEE_SPA has SEOJUN completed + JIEUN paid + demo awaiting_return occupying
      spotsAvailable: 2,
      requirementsBodyKo: bullets(['블로그 일방문자수 200명 이상', '뷰티·여행 카테고리 블로그']),
      benefitsBodyKo: bullets(['오션뷰 스파 90분 2인', '웰컴 티 + 디저트']),
      paidArticleFee: 200_000,
      contentGuideBodyKo: feeSpaGuide,
      requiredKeywords: ['나트랑 스파'],
      requiredHashtags: ['나트랑스파', '캠페인허브협찬'],
      noticeBodyKo: sponsorshipNotice,
      status: 'active',
      brandId: SEED_BRAND_HOIAN_ID,
    },
    update: {
      ...applicationWindow({
        opensIn: -10,
        endsIn: 20,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 14,
      }),
      spotsAvailable: 2,
      status: 'active',
      paidArticleFee: 200_000,
      contentGuideBodyKo: feeSpaGuide,
      noticeBodyKo: sponsorshipNotice,
    },
  });

  // 원고료 지급 PRO — 체험단과 같은 흐름. PRO 유형도 옵션을 쓸 수 있음을 보여준다.
  const feeProGuide = buildBody([
    { type: 'h2', text: '다낭 프리미엄 풀빌라 1박 + 원고료' },
    { type: 'img', url: picsum('danang-fee-pool-villa'), caption: '프라이빗 풀' },
    {
      type: 'p',
      text: '풀빌라 1박 숙박 후 블로그 후기 1건 + 인스타그램 릴스 1건. 원고료가 별도로 지급됩니다.',
    },
  ]);
  await prisma.campaign.upsert({
    where: { id: SEED_CMP_FEE_PRO_ID },
    create: {
      id: SEED_CMP_FEE_PRO_ID,
      titleKo: '[시드] 다낭 프리미엄 풀빌라 1박 PRO (원고료 지급)',
      campaignType: 'pro',
      city: 'da_nang',
      theme: 'accommodation',
      introKo: '다낭 프라이빗 풀빌라 1박 체험 + 원고료 500,000원 지급. PRO 인플루언서 대상.',
      businessNameKo: '다낭 풀빌라 리조트',
      isAlwaysOpen: false,
      ...applicationWindow({
        opensIn: -7,
        endsIn: 21,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 14,
      }),
      thumbnailUrl: picsum('danang-fee-pool-villa-thumb', 800, 600),
      detailImageUrls: detailImages('danang-fee-pool-villa-detail'),
      totalSpots: 3,
      baseHeadcount: 2,
      // FEE_PRO has demo completed occupying
      spotsAvailable: 2,
      requirementsBodyKo: bullets(['인스타 팔로워 10,000명 이상', '숙소 리뷰 콘텐츠 경험']),
      benefitsBodyKo: bullets(['풀빌라 1박 (2인)', '조식 2인', '공항 픽업']),
      paidArticleFee: 500_000,
      contentGuideBodyKo: feeProGuide,
      requiredKeywords: ['다낭 풀빌라'],
      requiredHashtags: ['다낭풀빌라', '캠페인허브PRO'],
      noticeBodyKo: sponsorshipNotice,
      status: 'active',
      brandId: SEED_BRAND_RESORT_ID,
    },
    update: {
      ...applicationWindow({
        opensIn: -7,
        endsIn: 21,
        announceAfter: 3,
        contentAfter: 4,
        contentDays: 14,
      }),
      spotsAvailable: 2,
      status: 'active',
      paidArticleFee: 500_000,
      contentGuideBodyKo: feeProGuide,
      noticeBodyKo: sponsorshipNotice,
    },
  });

  // Seeded campaigns represent already-live listings, so publish them all
  // (isVisible=true). New campaigns created via the admin/brand flow are born
  // hidden — that default only applies to runtime creation, not seed data.
  await prisma.campaign.updateMany({ data: { isVisible: true } });

  console.log('Seeding applications…');
  // 리턴 마감(contentDueAt)은 **리턴 대기에 착지할 때** 정해지고 그 뒤 단계(검수 중·
  // 완료·지급 완료)까지 남는다. 그래서 그 단계의 시드 행은 반드시 마감을 갖는다 —
  // 없으면 목록의 후기 제출 칸이 날짜 대신 `대기 중`으로 떨어지고 마감일 정렬에서도
  // NULL 취급돼 맨 뒤로 밀린다.
  //
  // 값을 손으로 적지 않고 운영과 같은 함수로 뽑는 이유: 파생값과 **하루라도** 어긋나면
  // 앱이 그걸 「관리자가 협의해서 옮긴 마감」으로 읽어(nextContentDueAt) 일정 변경 때
  // 따라 옮기지 않는다. 눈에 안 보이는 차이가 동작을 가른다. 그래서 이용일을 상수로
  // 두고 create·update 양쪽이 같은 값에서 파생시킨다(update에도 넣어야 이미 만들어진
  // 개발 DB 행이 재시딩으로 고쳐진다 — 없으면 새로 만든 DB에서만 맞는다).
  //
  // **리턴 대기 행의 이용일은 마감에서 역산한다.** 절대 날짜로 박아 두면 시간이 지나
  // 전부 `기한 경과`(빨강)로만 보여서 여유·당일 상태를 개발 중에 확인할 수 없다 —
  // 2026-09-15에 실제로 세 건 다 그렇게 됐다. 지난 일(완료·노쇼·취소·반려)도 이제
  // 오늘 기준 음수 offset이다(파일 맨 위 dayFromToday 주석).

  // 리턴 마감이 오늘로부터 `daysUntilDue`일 뒤가 되도록 하는 이용일.
  // @db.Date 칼럼이라 UTC 자정으로 만든다(Prisma가 그 규약으로 왕복시킨다).
  // 마감 = 이용일 + (등록기간 - 1)이므로 역산한다 — 시드를 읽을 때 "이 행은 목록에서
  // D-12로 보인다"가 바로 드러나는 편이 유지하기 쉽다.
  const visitDateForDueIn = (daysUntilDue: number): Date => {
    const today = new Date(`${kstToday()}T00:00:00Z`).getTime();
    return new Date(today + (daysUntilDue - (RETURN_CONTENT_WINDOW_DAYS - 1)) * DAY_MS);
  };
  // 제출·검수 시각처럼 "며칠 전"이라는 관계만 의미 있는 instant.
  const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

  // 1. pending — admin이 선정/거절할 수 있는 케이스
  await prisma.application.upsert({
    where: { id: SEED_APP_TOUR_MINJI_PENDING },
    create: {
      id: SEED_APP_TOUR_MINJI_PENDING,
      campaignId: SEED_CMP_TOUR_ID,
      influencerId: SEED_INF_MINJI_ID,
      visitDate: dayFromToday(16),
      numAdults: 2,
      numChildren: 0,
      status: 'pending',
    },
    update: { status: 'pending', visitDate: dayFromToday(16) },
  });
  // 2. completed (with approved RC) — 정상 흐름 완료 케이스
  const tourSeojunVisit = dayFromToday(-14);
  await prisma.application.upsert({
    where: { id: SEED_APP_TOUR_SEOJUN_COMPLETED },
    create: {
      id: SEED_APP_TOUR_SEOJUN_COMPLETED,
      campaignId: SEED_CMP_TOUR_ID,
      influencerId: SEED_INF_SEOJUN_ID,
      appliedAt: appliedBefore(tourSeojunVisit, 7),
      visitDate: tourSeojunVisit,
      numAdults: 1,
      numChildren: 0,
      status: 'completed',
      contentDueAt: contentDueAtFromVisitDate(tourSeojunVisit),
    },
    update: {
      status: 'completed',
      appliedAt: appliedBefore(tourSeojunVisit, 7),
      visitDate: tourSeojunVisit,
      contentDueAt: contentDueAtFromVisitDate(tourSeojunVisit),
    },
  });
  // 3. in_progress — admin이 awaiting_return으로 전이 가능
  const foodMinjiVisit = dayFromToday(-1);
  await prisma.application.upsert({
    where: { id: SEED_APP_FOOD_MINJI_IN_PROGRESS },
    create: {
      id: SEED_APP_FOOD_MINJI_IN_PROGRESS,
      campaignId: SEED_CMP_FOOD_ID,
      influencerId: SEED_INF_MINJI_ID,
      appliedAt: appliedBefore(foodMinjiVisit, 7),
      visitDate: foodMinjiVisit,
      numAdults: 2,
      numChildren: 0,
      status: 'in_progress',
    },
    update: {
      status: 'in_progress',
      appliedAt: appliedBefore(foodMinjiVisit, 7),
      visitDate: foodMinjiVisit,
    },
  });
  // 4. awaiting_return — 인플루언서가 후기 URL 제출할 수 있는 케이스.
  //    **마감 경과 케이스**: 후기 제출 칸이 빨강 `D+8`, 상태 칸에 `기한 경과`가 붙는다.
  const foodSeojunVisit = visitDateForDueIn(-8);
  await prisma.application.upsert({
    where: { id: SEED_APP_FOOD_SEOJUN_AWAITING },
    create: {
      id: SEED_APP_FOOD_SEOJUN_AWAITING,
      campaignId: SEED_CMP_FOOD_ID,
      influencerId: SEED_INF_SEOJUN_ID,
      appliedAt: appliedBefore(foodSeojunVisit, 7),
      visitDate: foodSeojunVisit,
      numAdults: 1,
      numChildren: 0,
      status: 'awaiting_return',
      contentDueAt: contentDueAtFromVisitDate(foodSeojunVisit),
    },
    update: {
      status: 'awaiting_return',
      // 이용일도 다시 쓴다 — 상대일이라 재시딩마다 움직이는데, 여기서 빠지면 기존
      // 행은 옛 이용일에 새 마감이 붙어 파생 관계가 깨진다.
      appliedAt: appliedBefore(foodSeojunVisit, 7),
      visitDate: foodSeojunVisit,
      contentDueAt: contentDueAtFromVisitDate(foodSeojunVisit),
    },
  });
  // 5. under_review (RC submitted) — admin/brand가 승인/재제출 결정할 수 있는 케이스
  //    마감은 내일이고, 사흘 전(그제) 제출해 검수를 기다린다.
  const foodJieunVisit = dayFromToday(-8);
  await prisma.application.upsert({
    where: { id: SEED_APP_FOOD_JIEUN_UNDER_REVIEW },
    create: {
      id: SEED_APP_FOOD_JIEUN_UNDER_REVIEW,
      campaignId: SEED_CMP_FOOD_ID,
      influencerId: SEED_INF_JIEUN_ID,
      appliedAt: appliedBefore(foodJieunVisit, 7),
      visitDate: foodJieunVisit,
      numAdults: 2,
      numChildren: 0,
      status: 'under_review',
      contentDueAt: contentDueAtFromVisitDate(foodJieunVisit),
    },
    update: {
      status: 'under_review',
      appliedAt: appliedBefore(foodJieunVisit, 7),
      visitDate: foodJieunVisit,
      contentDueAt: contentDueAtFromVisitDate(foodJieunVisit),
    },
  });
  // 6. awaiting_return + RC rejected — 재제출 요청 받은 케이스.
  //    후기 제출 칸이 `후기 보기` + `재제출 요청` + 마감일 세 줄로 나오는 유일한 행이다.
  //    **마감 당일 케이스**: 오늘이 마감이라 `D-day`(노랑). 경과 직전 색을 여기서 본다.
  const hotelMinjiVisit = visitDateForDueIn(0);
  await prisma.application.upsert({
    where: { id: SEED_APP_HOTEL_MINJI_REJECTED_RC },
    create: {
      id: SEED_APP_HOTEL_MINJI_REJECTED_RC,
      campaignId: SEED_CMP_HOTEL_ID,
      influencerId: SEED_INF_MINJI_ID,
      appliedAt: appliedBefore(hotelMinjiVisit, 7),
      visitDate: hotelMinjiVisit,
      numAdults: 2,
      numChildren: 0,
      status: 'awaiting_return',
      contentDueAt: contentDueAtFromVisitDate(hotelMinjiVisit),
    },
    update: {
      status: 'awaiting_return',
      appliedAt: appliedBefore(hotelMinjiVisit, 7),
      visitDate: hotelMinjiVisit,
      contentDueAt: contentDueAtFromVisitDate(hotelMinjiVisit),
    },
  });
  // 7. selected — 선정 통지된 케이스 (체험 시작 전)
  await prisma.application.upsert({
    where: { id: SEED_APP_PAID_JIEUN_SELECTED },
    create: {
      id: SEED_APP_PAID_JIEUN_SELECTED,
      campaignId: SEED_CMP_PAID_ID,
      influencerId: SEED_INF_JIEUN_ID,
      // 기자단은 인원을 받지 않는다 — 0/0이 아니면 본인 수정 창이
      // 「이 캠페인은 인원을 입력받지 않습니다」로 저장을 거절한다.
      // 아래 기자단 신청 건들도 같은 이유로 0/0이다.
      visitDate: dayFromToday(9),
      numAdults: 0,
      numChildren: 0,
      status: 'selected',
    },
    update: { status: 'selected', visitDate: dayFromToday(9) },
  });
  // 7-b. 기자단 리턴 대기 — 참여 확정 즉시 이 상태가 되고 바로 제출할 수 있다.
  //      마감은 발행 가능일 + 9일(KST 24:00)이라 확정 시점에 이미 정해져 있다.
  //      **마감 여유 케이스**: `D-12`(노랑). 이용일(=발행 가능일)도 오늘+3이라
  //      이용 일정 칼럼의 `D-3`(임박, 빨강)까지 이 행 하나에서 같이 보인다.
  const paidSeojunVisit = visitDateForDueIn(12);
  await prisma.application.upsert({
    where: { id: SEED_APP_PAID_SEOJUN_AWAITING },
    create: {
      id: SEED_APP_PAID_SEOJUN_AWAITING,
      campaignId: SEED_CMP_PAID_ID,
      influencerId: SEED_INF_SEOJUN_ID,
      // 확정(7일 전)보다 앞서야 한다 — 발행 가능일(오늘+3) 13일 전 = 10일 전 신청.
      appliedAt: appliedBefore(paidSeojunVisit, 13),
      visitDate: paidSeojunVisit,
      numAdults: 0,
      numChildren: 0,
      status: 'awaiting_return',
      // 확정은 발행 가능일보다 앞서야 한다 — 이용일이 오늘 기준으로 움직이므로
      // 확정 시각도 같이 움직인다(절대 날짜로 두면 어느 순간 확정이 더 나중이 된다).
      confirmedAt: daysAgo(7),
      contentDueAt: contentDueAtFromVisitDate(paidSeojunVisit),
    },
    update: {
      status: 'awaiting_return',
      appliedAt: appliedBefore(paidSeojunVisit, 13),
      visitDate: paidSeojunVisit,
      confirmedAt: daysAgo(7),
      contentDueAt: contentDueAtFromVisitDate(paidSeojunVisit),
    },
  });
  // 7-c. 기자단 제출 완료 — 검수는 통과했고 지출부서 지급을 기다리는 상태.
  //      여기서 관리자가 [지급 완료 처리]를 누르면 생애주기가 끝난다.
  //      확정은 발행 가능일 7일 전, 제출은 그 8일 뒤, 검수는 다시 3일 뒤(어제).
  const paidMinjiVisit = dayFromToday(-12);
  await prisma.application.upsert({
    where: { id: SEED_APP_PAID_MINJI_COMPLETED },
    create: {
      id: SEED_APP_PAID_MINJI_COMPLETED,
      campaignId: SEED_CMP_PAID_ID,
      influencerId: SEED_INF_MINJI_ID,
      appliedAt: appliedBefore(paidMinjiVisit, 14),
      visitDate: paidMinjiVisit,
      numAdults: 0,
      numChildren: 0,
      status: 'completed',
      confirmedAt: kstAt(-19, '09:00'),
      confirmedByAdmin: true,
      contentDueAt: contentDueAtFromVisitDate(paidMinjiVisit),
    },
    update: {
      status: 'completed',
      appliedAt: appliedBefore(paidMinjiVisit, 14),
      visitDate: paidMinjiVisit,
      confirmedAt: kstAt(-19, '09:00'),
      contentDueAt: contentDueAtFromVisitDate(paidMinjiVisit),
    },
  });
  // 7-d. 원고료 지급 체험단 — 체험 흐름을 다 거친 뒤 지급 단계에 선 두 건.
  //      제출 완료(지급 대기)와 지급 완료를 나란히 두어 어드민 지원자 화면의
  //      「지급 완료 처리」 버튼과 「지급 완료」 필터를 함께 볼 수 있게 한다.
  //      마감은 체험단 완료 시드(SEED_APP_TOUR_SEOJUN_COMPLETED)와 같이 이용일에서 파생한다.
  const feeSeojunVisit = dayFromToday(-14);
  await prisma.application.upsert({
    where: { id: SEED_APP_FEE_SPA_SEOJUN_COMPLETED },
    create: {
      id: SEED_APP_FEE_SPA_SEOJUN_COMPLETED,
      campaignId: SEED_CMP_FEE_SPA_ID,
      influencerId: SEED_INF_SEOJUN_ID,
      appliedAt: appliedBefore(feeSeojunVisit, 10),
      visitDate: feeSeojunVisit,
      numAdults: 2,
      numChildren: 0,
      status: 'completed',
      confirmedAt: kstAt(-18, '10:00'),
      contentDueAt: contentDueAtFromVisitDate(feeSeojunVisit),
    },
    update: {
      status: 'completed',
      appliedAt: appliedBefore(feeSeojunVisit, 10),
      visitDate: feeSeojunVisit,
      confirmedAt: kstAt(-18, '10:00'),
      contentDueAt: contentDueAtFromVisitDate(feeSeojunVisit),
    },
  });
  const feeJieunVisit = dayFromToday(-20);
  await prisma.application.upsert({
    where: { id: SEED_APP_FEE_SPA_JIEUN_PAID },
    create: {
      id: SEED_APP_FEE_SPA_JIEUN_PAID,
      campaignId: SEED_CMP_FEE_SPA_ID,
      influencerId: SEED_INF_JIEUN_ID,
      appliedAt: appliedBefore(feeJieunVisit, 10),
      visitDate: feeJieunVisit,
      numAdults: 1,
      numChildren: 0,
      status: 'paid',
      confirmedAt: kstAt(-24, '10:00'),
      contentDueAt: contentDueAtFromVisitDate(feeJieunVisit),
    },
    update: {
      status: 'paid',
      appliedAt: appliedBefore(feeJieunVisit, 10),
      visitDate: feeJieunVisit,
      confirmedAt: kstAt(-24, '10:00'),
      contentDueAt: contentDueAtFromVisitDate(feeJieunVisit),
    },
  });
  // 8. no_show — 매너 온도 페널티 이력
  const tourJihoVisit = dayFromToday(-12);
  await prisma.application.upsert({
    where: { id: SEED_APP_TOUR_JIHO_NO_SHOW },
    create: {
      id: SEED_APP_TOUR_JIHO_NO_SHOW,
      campaignId: SEED_CMP_TOUR_ID,
      influencerId: SEED_INF_JIHO_ID,
      appliedAt: appliedBefore(tourJihoVisit, 7),
      visitDate: tourJihoVisit,
      numAdults: 1,
      numChildren: 0,
      status: 'no_show',
    },
    update: {
      status: 'no_show',
      appliedAt: appliedBefore(tourJihoVisit, 7),
      visitDate: tourJihoVisit,
    },
  });
  // 9. cancelled — 본인 취소 이력
  const foodJihoVisit = dayFromToday(-5);
  await prisma.application.upsert({
    where: { id: SEED_APP_FOOD_JIHO_CANCELLED },
    create: {
      id: SEED_APP_FOOD_JIHO_CANCELLED,
      campaignId: SEED_CMP_FOOD_ID,
      influencerId: SEED_INF_JIHO_ID,
      appliedAt: appliedBefore(foodJihoVisit, 7),
      visitDate: foodJihoVisit,
      numAdults: 1,
      numChildren: 0,
      status: 'cancelled',
    },
    update: {
      status: 'cancelled',
      appliedAt: appliedBefore(foodJihoVisit, 7),
      visitDate: foodJihoVisit,
    },
  });
  // 10. pending on hotel — 매너 95 인플루언서의 신청 (다중 캠페인 시연용)
  await prisma.application.upsert({
    where: { id: SEED_APP_HOTEL_SEOJUN_PENDING },
    create: {
      id: SEED_APP_HOTEL_SEOJUN_PENDING,
      campaignId: SEED_CMP_HOTEL_ID,
      influencerId: SEED_INF_SEOJUN_ID,
      visitDate: dayFromToday(21),
      numAdults: 2,
      numChildren: 0,
      status: 'pending',
    },
    update: { status: 'pending', visitDate: dayFromToday(21) },
  });
  // 11. rejected — admin이 거절한 신청 (낮은 매너 온도가 영향).
  //     EVENT는 사흘 전에 신청이 끝났으므로(-30 ~ -3) 그 안인 8일 전에 신청한 것으로 둔다.
  const eventJihoVisit = dayFromToday(-1);
  await prisma.application.upsert({
    where: { id: SEED_APP_EVENT_JIHO_REJECTED },
    create: {
      id: SEED_APP_EVENT_JIHO_REJECTED,
      campaignId: SEED_CMP_EVENT_ID,
      influencerId: SEED_INF_JIHO_ID,
      appliedAt: appliedBefore(eventJihoVisit, 7),
      visitDate: eventJihoVisit,
      numAdults: 1,
      numChildren: 0,
      status: 'rejected',
    },
    update: {
      status: 'rejected',
      appliedAt: appliedBefore(eventJihoVisit, 7),
      visitDate: eventJihoVisit,
    },
  });

  // Round-2 — apps on new campaigns. Mixes applicantTime (SPA / EVENT_NIGHT
  // collect time) + 성인/소아 combinations so the admin / mypage UIs have
  // varied data to demo.
  await prisma.application.upsert({
    where: { id: SEED_APP_SPA_MINJI_PENDING },
    create: {
      id: SEED_APP_SPA_MINJI_PENDING,
      campaignId: SEED_CMP_SPA_ID,
      influencerId: SEED_INF_MINJI_ID,
      visitDate: dayFromToday(11),
      applicantTime: '14:00',
      numAdults: 1,
      numChildren: 0,
      status: 'pending',
    },
    update: { status: 'pending', visitDate: dayFromToday(11) },
  });
  await prisma.application.upsert({
    where: { id: SEED_APP_SPA_SEOJUN_SELECTED },
    create: {
      id: SEED_APP_SPA_SEOJUN_SELECTED,
      campaignId: SEED_CMP_SPA_ID,
      influencerId: SEED_INF_SEOJUN_ID,
      visitDate: dayFromToday(8),
      applicantTime: '16:30',
      numAdults: 2,
      numChildren: 0,
      status: 'selected',
    },
    update: { status: 'selected', visitDate: dayFromToday(8) },
  });
  // 확정정보 검토 대기 — 인플루언서가 참여 확정과 함께 정보를 냈고 관리자 승인만
  // 남았다. 어드민 상세의 「확정 정보」 섹션에 검토 폼이 붙는 건이다.
  await prisma.application.upsert({
    where: { id: SEED_APP_SPA_JIEUN_CONFIRM_REVIEW },
    create: {
      id: SEED_APP_SPA_JIEUN_CONFIRM_REVIEW,
      campaignId: SEED_CMP_SPA_ID,
      influencerId: SEED_INF_JIEUN_ID,
      // 확정(3일 전)보다 앞서야 한다 — SPA 모집 시작(7일 전) 뒤인 5일 전.
      appliedAt: kstAt(-5, '10:00'),
      visitDate: dayFromToday(13),
      applicantTime: '11:00',
      numAdults: 1,
      numChildren: 0,
      status: 'confirmation_review',
      confirmedAt: daysAgo(3),
      confirmationReviewStatus: 'submitted',
      confirmationAnswers: [
        { fieldId: 'seed-spa-confirm-name', kind: 'text', text: '박지은' },
        { fieldId: 'seed-spa-confirm-hotel', kind: 'text', text: '푸꾸옥 그랜드 리조트' },
      ],
    },
    update: {
      status: 'confirmation_review',
      confirmationReviewStatus: 'submitted',
      appliedAt: kstAt(-5, '10:00'),
      visitDate: dayFromToday(13),
    },
  });
  // 재제출 요청을 받은 건 — 상태는 그대로 `확정정보 검토중`이고 하위 상태만 다르다.
  // 마이페이지의 「확정정보 재제출 필요」 뱃지·사유 안내가 이 건에서만 보인다.
  await prisma.application.upsert({
    where: { id: SEED_APP_SPA_JIHO_CONFIRM_REJECTED },
    create: {
      id: SEED_APP_SPA_JIHO_CONFIRM_REJECTED,
      campaignId: SEED_CMP_SPA_ID,
      influencerId: SEED_INF_JIHO_ID,
      appliedAt: kstAt(-5, '10:00'),
      visitDate: dayFromToday(14),
      applicantTime: '15:00',
      numAdults: 2,
      numChildren: 0,
      status: 'confirmation_review',
      // 그제 확정 → 같은 날 세 시간 뒤 재제출 요청.
      confirmedAt: kstAt(-2, '14:00'),
      confirmationReviewStatus: 'rejected',
      confirmationReviewNote:
        '숙소명이 "호텔"로만 적혀 있어 픽업 가능 여부를 확인할 수 없습니다. 정확한 숙소명으로 다시 입력해주세요.',
      confirmationReviewedAt: kstAt(-2, '17:00'),
      confirmationAnswers: [
        { fieldId: 'seed-spa-confirm-name', kind: 'text', text: '최지호' },
        { fieldId: 'seed-spa-confirm-hotel', kind: 'text', text: '호텔' },
      ],
    },
    update: {
      status: 'confirmation_review',
      confirmationReviewStatus: 'rejected',
      appliedAt: kstAt(-5, '10:00'),
      visitDate: dayFromToday(14),
      confirmedAt: kstAt(-2, '14:00'),
      confirmationReviewedAt: kstAt(-2, '17:00'),
    },
  });
  await prisma.application.upsert({
    where: { id: SEED_APP_PAID_HOTEL_JIEUN_PENDING },
    create: {
      id: SEED_APP_PAID_HOTEL_JIEUN_PENDING,
      campaignId: SEED_CMP_PAID_HOTEL_ID,
      influencerId: SEED_INF_JIEUN_ID,
      visitDate: dayFromToday(19),
      numAdults: 0,
      numChildren: 0,
      status: 'pending',
    },
    update: { status: 'pending', visitDate: dayFromToday(19) },
  });
  await prisma.application.upsert({
    where: { id: SEED_APP_EVENT_NIGHT_MINJI_SELECTED },
    create: {
      id: SEED_APP_EVENT_NIGHT_MINJI_SELECTED,
      campaignId: SEED_CMP_EVENT_NIGHT_ID,
      influencerId: SEED_INF_MINJI_ID,
      visitDate: dayFromToday(6),
      applicantTime: '19:30',
      numAdults: 2,
      numChildren: 1,
      status: 'selected',
    },
    update: { status: 'selected', visitDate: dayFromToday(6) },
  });
  await prisma.application.upsert({
    where: { id: SEED_APP_EVENT_NIGHT_JIHO_PENDING },
    create: {
      id: SEED_APP_EVENT_NIGHT_JIHO_PENDING,
      campaignId: SEED_CMP_EVENT_NIGHT_ID,
      influencerId: SEED_INF_JIHO_ID,
      visitDate: dayFromToday(7),
      applicantTime: '20:00',
      numAdults: 1,
      numChildren: 0,
      status: 'pending',
    },
    update: { status: 'pending', visitDate: dayFromToday(7) },
  });
  await prisma.application.upsert({
    where: { id: SEED_APP_VEHICLE_SEOJUN_SELECTED },
    create: {
      id: SEED_APP_VEHICLE_SEOJUN_SELECTED,
      campaignId: SEED_CMP_VEHICLE_ID,
      influencerId: SEED_INF_SEOJUN_ID,
      visitDate: dayFromToday(24),
      numAdults: 2,
      numChildren: 2,
      status: 'selected',
    },
    update: { status: 'selected', visitDate: dayFromToday(24) },
  });
  const vehicleJieunVisit = dayFromToday(-2);
  await prisma.application.upsert({
    where: { id: SEED_APP_VEHICLE_JIEUN_IN_PROGRESS },
    create: {
      id: SEED_APP_VEHICLE_JIEUN_IN_PROGRESS,
      campaignId: SEED_CMP_VEHICLE_ID,
      influencerId: SEED_INF_JIEUN_ID,
      appliedAt: appliedBefore(vehicleJieunVisit, 7),
      visitDate: vehicleJieunVisit,
      numAdults: 2,
      numChildren: 0,
      status: 'in_progress',
    },
    update: {
      status: 'in_progress',
      appliedAt: appliedBefore(vehicleJieunVisit, 7),
      visitDate: vehicleJieunVisit,
    },
  });
  await prisma.application.upsert({
    where: { id: SEED_APP_VEHICLE_MINJI_PENDING },
    create: {
      id: SEED_APP_VEHICLE_MINJI_PENDING,
      campaignId: SEED_CMP_VEHICLE_ID,
      influencerId: SEED_INF_MINJI_ID,
      visitDate: dayFromToday(27),
      numAdults: 2,
      numChildren: 1,
      status: 'pending',
    },
    update: { status: 'pending', visitDate: dayFromToday(27) },
  });

  console.log('Seeding verified socials…');
  // 인증된 인플루언서 데모. minji/seojun은 블로그 "소유권 인증"까지 마쳐 이름 옆
  // 초록 인증 뱃지가 붙고, jieun은 블로그·인스타 "존재 인증"만(소유권 미인증)이라
  // 소셜 행은 보이되 이름 옆 뱃지는 없다. jiho는 미인증 유지.
  // 인증은 한 달 전, 최근 글은 그 사흘 전.
  const VERIFIED_AT = kstAt(-30, '09:00').toISOString();
  const blogSnap = (
    url: string,
    title: string,
    dailyVisitors: number,
    recentPostCount: number,
  ) => ({
    platform: 'blog',
    url,
    verified: true,
    verifiedAt: VERIFIED_AT,
    title,
    handle: null,
    imageUrl: null,
    followers: null,
    following: null,
    posts: null,
    subscribers: null,
    subscribersText: null,
    avgViews: null,
    videoCount: null,
    dailyVisitors,
    recentPostCount,
    latestPostAt: kstAt(-33, '09:00').toISOString(),
  });
  const igSnap = (
    url: string,
    handle: string,
    title: string,
    followers: number,
    following: number,
    posts: number,
  ) => ({
    platform: 'instagram',
    url,
    verified: true,
    verifiedAt: VERIFIED_AT,
    title,
    handle,
    imageUrl: null,
    followers,
    following,
    posts,
    subscribers: null,
    subscribersText: null,
    avgViews: null,
    videoCount: null,
    dailyVisitors: null,
    recentPostCount: null,
    latestPostAt: null,
  });
  const asJson = (v: unknown) => v as Prisma.InputJsonValue;

  const minjiSocials = {
    blog: blogSnap('https://blog.naver.com/demo_minji_travel', '민지의 다낭 여행노트', 250, 15),
    instagram: igSnap(
      'https://instagram.com/demo_minji_travel',
      '@minji_travel',
      '민지 ✈️ 여행',
      3200,
      820,
      210,
    ),
  };
  const seojunSocials = {
    blog: blogSnap('https://blog.naver.com/demo_seojun_vietnam', '서준의 베트남 기록', 450, 28),
  };
  const jieunSocials = {
    blog: blogSnap('https://blog.naver.com/demo_jieun_life', '지은의 여행일상', 120, 9),
    instagram: igSnap(
      'https://instagram.com/demo_jieun_daily',
      '@jieun_daily',
      '지은 daily',
      890,
      430,
      150,
    ),
  };

  await prisma.influencer.update({
    where: { id: SEED_INF_MINJI_ID },
    data: { verifiedSocials: asJson(minjiSocials) },
  });
  await prisma.influencer.update({
    where: { id: SEED_INF_SEOJUN_ID },
    data: { verifiedSocials: asJson(seojunSocials) },
  });
  await prisma.influencer.update({
    where: { id: SEED_INF_JIEUN_ID },
    data: { verifiedSocials: asJson(jieunSocials) },
  });

  // 소유권 인증(verifiedAt 세팅) — blogId는 blogUrl에서 파생된 값과 일치해야 조회
  // 시 ownershipVerified=true로 주입된다(withBlogOwnership).
  await prisma.blogOwnership.upsert({
    where: { influencerId: SEED_INF_MINJI_ID },
    create: {
      id: SEED_BLOGOWN_MINJI,
      influencerId: SEED_INF_MINJI_ID,
      blogId: 'minji_travel',
      blogUrl: 'https://blog.naver.com/demo_minji_travel',
      code: null,
      verifiedAt: new Date(VERIFIED_AT),
    },
    update: {
      blogId: 'minji_travel',
      blogUrl: 'https://blog.naver.com/demo_minji_travel',
      code: null,
      verifiedAt: new Date(VERIFIED_AT),
    },
  });
  await prisma.blogOwnership.upsert({
    where: { influencerId: SEED_INF_SEOJUN_ID },
    create: {
      id: SEED_BLOGOWN_SEOJUN,
      influencerId: SEED_INF_SEOJUN_ID,
      blogId: 'seojun_vietnam',
      blogUrl: 'https://blog.naver.com/demo_seojun_vietnam',
      code: null,
      verifiedAt: new Date(VERIFIED_AT),
    },
    update: {
      blogId: 'seojun_vietnam',
      blogUrl: 'https://blog.naver.com/demo_seojun_vietnam',
      code: null,
      verifiedAt: new Date(VERIFIED_AT),
    },
  });

  // 신청 스냅샷에도 동일 URL·소셜을 심어 admin 지원자 목록에서도 인증 뱃지/소셜
  // 행이 뜨게 한다(지원자 목록은 신청 시점 스냅샷을 읽으므로).
  await prisma.application.updateMany({
    where: { influencerId: SEED_INF_MINJI_ID },
    data: {
      blogUrl: 'https://blog.naver.com/demo_minji_travel',
      instagramUrl: 'https://instagram.com/demo_minji_travel',
      verifiedSocials: asJson(minjiSocials),
    },
  });
  await prisma.application.updateMany({
    where: { influencerId: SEED_INF_SEOJUN_ID },
    data: {
      blogUrl: 'https://blog.naver.com/demo_seojun_vietnam',
      verifiedSocials: asJson(seojunSocials),
    },
  });
  await prisma.application.updateMany({
    where: { influencerId: SEED_INF_JIEUN_ID },
    data: {
      blogUrl: 'https://blog.naver.com/demo_jieun_life',
      instagramUrl: 'https://instagram.com/demo_jieun_daily',
      verifiedSocials: asJson(jieunSocials),
    },
  });

  console.log('Seeding return contents…');
  // create와 update 양쪽이 같은 값을 쓰도록 뽑아 둔다 — create에만 넣으면 이미 있는
  // 행은 재실행해도 그대로라 "시드를 고쳤는데 화면이 안 바뀐다"가 된다.
  const SEED_LINKS_TOUR_SEOJUN = [
    {
      url: 'https://blog.naver.com/demo_seojun_vietnam/banahills-review',
      bannerInserted: true,
      captures: [],
    },
  ];
  // 한 캠페인에 두 글을 낸 건 — 링크별 배너 신고가 갈리는 모습을 볼 수 있게 둔다.
  const SEED_LINKS_FOOD_JIEUN = [
    {
      url: 'https://blog.naver.com/demo_jieun_life/hoian-massage',
      bannerInserted: true,
      captures: [],
    },
    {
      url: 'https://blog.naver.com/demo_jieun_life/hoian-massage-tips',
      bannerInserted: false,
      captures: [],
    },
  ];
  await prisma.returnContent.upsert({
    where: { id: SEED_RC_TOUR_SEOJUN_APPROVED },
    create: {
      id: SEED_RC_TOUR_SEOJUN_APPROVED,
      applicationId: SEED_APP_TOUR_SEOJUN_COMPLETED,
      links: asJson(SEED_LINKS_TOUR_SEOJUN),
      status: 'approved',
      // submittedAt은 @default(now())라 명시하지 않으면 **시딩 시각**이 된다. 그러면
      // 마감(이용일+9일)을 한참 넘긴 제출이 되어 상세 모달에 `기한 경과 제출` 뱃지가
      // 전부 잘못 붙고, 검수 시각보다 제출이 나중이 된다. 마감 전으로 못박는다
      // (이용 5일 뒤 제출, 그 이틀 뒤 검수).
      submittedAt: kstAt(-9, '09:00'),
      reviewedAt: kstAt(-7, '09:00'),
    },
    update: {
      status: 'approved',
      links: asJson(SEED_LINKS_TOUR_SEOJUN),
      submittedAt: kstAt(-9, '09:00'),
      reviewedAt: kstAt(-7, '09:00'),
    },
  });
  await prisma.returnContent.upsert({
    where: { id: SEED_RC_FOOD_JIEUN_SUBMITTED },
    create: {
      id: SEED_RC_FOOD_JIEUN_SUBMITTED,
      applicationId: SEED_APP_FOOD_JIEUN_UNDER_REVIEW,
      links: asJson(SEED_LINKS_FOOD_JIEUN),
      status: 'submitted',
      // 마감(내일) 사흘 전 제출 — 아직 검수 전이라 reviewedAt은 없다.
      submittedAt: kstAt(-2, '09:00'),
    },
    update: {
      status: 'submitted',
      reviewNote: null,
      reviewedAt: null,
      links: asJson(SEED_LINKS_FOOD_JIEUN),
      submittedAt: kstAt(-2, '09:00'),
    },
  });
  await prisma.returnContent.upsert({
    where: { id: SEED_RC_HOTEL_MINJI_REJECTED },
    create: {
      id: SEED_RC_HOTEL_MINJI_REJECTED,
      applicationId: SEED_APP_HOTEL_MINJI_REJECTED_RC,
      // 표기 누락으로 반려된 건 — 배너 미삽입 신고 그대로 남긴다.
      links: asJson([
        {
          url: 'https://blog.naver.com/demo_minji_travel/danang-resort',
          bannerInserted: false,
          captures: [],
        },
      ]),
      status: 'rejected',
      reviewNote:
        '본문에 협찬 표기가 누락되었습니다. 공정위 가이드에 맞춰 보강 후 재제출 부탁드립니다.',
      // 이 지원건의 이용일이 오늘 기준이라 제출·검수도 같이 움직여야 앞뒤가 맞는다
      // (이용 → 제출 → 반려 → 지금 재제출 대기). submittedAt은 @default(now())라
      // 명시하지 않으면 시딩 시각이 되어 "반려된 뒤에 제출한" 순서가 된다.
      submittedAt: daysAgo(4),
      reviewedAt: daysAgo(2),
    },
    update: {
      status: 'rejected',
      reviewNote:
        '본문에 협찬 표기가 누락되었습니다. 공정위 가이드에 맞춰 보강 후 재제출 부탁드립니다.',
      submittedAt: daysAgo(4),
      reviewedAt: daysAgo(2),
    },
  });
  // 기자단 승인 건 — 링크 2개에 캡쳐가 각각 붙는다(상단 노출형). 검수는 끝났고
  // 지원건은 completed(제출 완료)라 [지급 완료 처리] 버튼이 보인다.
  await prisma.returnContent.upsert({
    where: { id: SEED_RC_PAID_MINJI_APPROVED },
    create: {
      id: SEED_RC_PAID_MINJI_APPROVED,
      applicationId: SEED_APP_PAID_MINJI_COMPLETED,
      links: asJson([
        {
          url: 'https://blog.naver.com/demo_minji_travel/nhatrang-vehicle-1',
          bannerInserted: true,
          captures: [],
        },
        {
          url: 'https://blog.naver.com/demo_minji_travel/nhatrang-vehicle-2',
          bannerInserted: true,
          captures: [],
        },
      ]),
      status: 'approved',
      submittedAt: kstAt(-4, '09:00'),
      reviewedAt: kstAt(-1, '09:00'),
    },
    update: {
      status: 'approved',
      submittedAt: kstAt(-4, '09:00'),
      reviewedAt: kstAt(-1, '09:00'),
    },
  });
  // 원고료 지급 체험단 승인 건 두 개 — 지원건 상태만 다르다(제출 완료 / 지급 완료).
  // 정산 서류는 넣지 않는다. 스토리지에 실제 파일이 없어 어드민 상세의 서류 열기가
  // 깨지기 때문이다(기자단 승인 시드도 같은 이유로 비워 둔다).
  await prisma.returnContent.upsert({
    where: { id: SEED_RC_FEE_SPA_SEOJUN_APPROVED },
    create: {
      id: SEED_RC_FEE_SPA_SEOJUN_APPROVED,
      applicationId: SEED_APP_FEE_SPA_SEOJUN_COMPLETED,
      links: asJson([
        {
          url: 'https://blog.naver.com/demo_seojun_vietnam/nhatrang-ocean-spa',
          bannerInserted: true,
          captures: [],
        },
      ]),
      status: 'approved',
      submittedAt: kstAt(-8, '09:00'),
      reviewedAt: kstAt(-6, '09:00'),
    },
    update: {
      status: 'approved',
      submittedAt: kstAt(-8, '09:00'),
      reviewedAt: kstAt(-6, '09:00'),
    },
  });
  await prisma.returnContent.upsert({
    where: { id: SEED_RC_FEE_SPA_JIEUN_APPROVED },
    create: {
      id: SEED_RC_FEE_SPA_JIEUN_APPROVED,
      applicationId: SEED_APP_FEE_SPA_JIEUN_PAID,
      links: asJson([
        {
          url: 'https://blog.naver.com/demo_jieun_life/nhatrang-ocean-spa',
          bannerInserted: true,
          captures: [],
        },
      ]),
      status: 'approved',
      submittedAt: kstAt(-14, '09:00'),
      reviewedAt: kstAt(-12, '09:00'),
    },
    update: {
      status: 'approved',
      submittedAt: kstAt(-14, '09:00'),
      reviewedAt: kstAt(-12, '09:00'),
    },
  });

  console.log('Seeding customer service…');
  const noticeBody = (text: string) => buildBody([{ type: 'p', text }]);
  const faqAnswer = (text: string) => buildBody([{ type: 'p', text }]);

  // Notices — 3 sample posts, one pinned.
  const SEED_NOTICE_OPEN = '00000000-0000-0000-0000-000000000400';
  const SEED_NOTICE_HOLIDAY = '00000000-0000-0000-0000-000000000401';
  const SEED_NOTICE_PRIVACY = '00000000-0000-0000-0000-000000000402';
  const SEED_NOTICE_MANNER = '00000000-0000-0000-0000-000000000403';
  const SEED_NOTICE_DRAFT = '00000000-0000-0000-0000-000000000404';
  await prisma.notice.upsert({
    where: { id: SEED_NOTICE_OPEN },
    create: {
      id: SEED_NOTICE_OPEN,
      titleKo: '[공지] Sponsorship 베타 오픈 안내',
      bodyKo: noticeBody(
        '안녕하세요, Sponsorship 운영팀입니다. 베트남 지역 체험단·기자단·이벤트 캠페인을 한 곳에서 관리할 수 있는 베타 서비스를 오픈했습니다. 이용 중 문의는 고객센터 1:1 문의를 활용해주세요.',
      ),
      pinned: true,
    },
    update: { pinned: true },
  });
  await prisma.notice.upsert({
    where: { id: SEED_NOTICE_HOLIDAY },
    create: {
      id: SEED_NOTICE_HOLIDAY,
      titleKo: '추석 연휴 응대 일정 안내',
      bodyKo: noticeBody(
        '추석 연휴(10/3~10/6) 기간 동안 1:1 문의 답변이 다소 지연될 수 있습니다. 연휴 이후 순차적으로 답변드리겠습니다.',
      ),
    },
    update: {},
  });
  await prisma.notice.upsert({
    where: { id: SEED_NOTICE_PRIVACY },
    create: {
      id: SEED_NOTICE_PRIVACY,
      titleKo: '개인정보 처리방침 개정 안내',
      bodyKo: noticeBody(
        '캠페인 신청 시 수집되는 개인정보 항목이 일부 추가되었습니다. 자세한 내용은 개인정보 처리방침 페이지를 확인해주세요.',
      ),
    },
    update: {},
  });
  await prisma.notice.upsert({
    where: { id: SEED_NOTICE_MANNER },
    create: {
      id: SEED_NOTICE_MANNER,
      titleKo: '매너 온도 운영 안내',
      bodyKo: noticeBody(
        '신뢰도 기반 운영을 위해 매너 온도(0–100점)를 도입했습니다. 노쇼·취소·미제출에 따라 점수가 조정되며, 본인 점수는 마이페이지에서 확인할 수 없습니다.',
      ),
    },
    update: {},
  });
  // Draft notice — visible only to admin, sanity check for isPublished gating.
  await prisma.notice.upsert({
    where: { id: SEED_NOTICE_DRAFT },
    create: {
      id: SEED_NOTICE_DRAFT,
      titleKo: '[비공개 초안] 7월 대규모 체험단 모집 예고',
      bodyKo: noticeBody('아직 외부에 공개되지 않은 초안. 어드민만 확인 가능합니다.'),
      isPublished: false,
    },
    update: { isPublished: false },
  });

  // FAQs — 4 sample entries.
  const SEED_FAQ_APPLY = '00000000-0000-0000-0000-000000000410';
  const SEED_FAQ_SELECTION = '00000000-0000-0000-0000-000000000411';
  const SEED_FAQ_RETURN = '00000000-0000-0000-0000-000000000412';
  const SEED_FAQ_CANCEL = '00000000-0000-0000-0000-000000000413';
  const SEED_FAQ_MANNER = '00000000-0000-0000-0000-000000000414';
  const SEED_FAQ_PAID_SETTLE = '00000000-0000-0000-0000-000000000415';
  const SEED_FAQ_ACCOUNT = '00000000-0000-0000-0000-000000000416';
  await prisma.faq.upsert({
    where: { id: SEED_FAQ_APPLY },
    create: {
      id: SEED_FAQ_APPLY,
      questionKo: '캠페인 지원은 어떻게 하나요?',
      answerKo: faqAnswer(
        '캠페인 상세 페이지의 "지원하기" 버튼을 눌러 신청서를 작성하시면 됩니다. 인플루언서 계정만 지원 가능합니다.',
      ),
      sortOrder: 10,
    },
    update: { sortOrder: 10 },
  });
  await prisma.faq.upsert({
    where: { id: SEED_FAQ_SELECTION },
    create: {
      id: SEED_FAQ_SELECTION,
      questionKo: '선정 결과는 언제 알 수 있나요?',
      answerKo: faqAnswer(
        '캠페인별 선정 결과는 방문/이용일 기준 1~2주 전에 알림톡으로 안내해 드립니다. 상시 모집 캠페인은 콘텐츠 가이드 본문을 참고해주세요.',
      ),
      sortOrder: 20,
    },
    update: { sortOrder: 20 },
  });
  await prisma.faq.upsert({
    where: { id: SEED_FAQ_RETURN },
    create: {
      id: SEED_FAQ_RETURN,
      questionKo: '리턴 콘텐츠는 어디에 제출하나요?',
      answerKo: faqAnswer(
        '마이페이지 > 나의 캠페인에서 해당 캠페인을 열고 "리턴 URL 제출"을 사용해주세요. 등록 기간 내에 제출해야 합니다.',
      ),
      sortOrder: 30,
    },
    update: { sortOrder: 30 },
  });
  await prisma.faq.upsert({
    where: { id: SEED_FAQ_CANCEL },
    create: {
      id: SEED_FAQ_CANCEL,
      questionKo: '체험을 취소하고 싶어요.',
      answerKo: faqAnswer(
        '체험 3일 전까지는 마이페이지에서 취소가 가능합니다. 이후에는 1:1 문의로 사유를 알려주세요. 노쇼 시 매너 온도 페널티가 적용됩니다.',
      ),
      sortOrder: 40,
    },
    update: { sortOrder: 40 },
  });
  await prisma.faq.upsert({
    where: { id: SEED_FAQ_MANNER },
    create: {
      id: SEED_FAQ_MANNER,
      questionKo: '매너 온도는 어떻게 확인하나요?',
      answerKo: faqAnswer(
        '본인 매너 온도는 외부에 공개되지 않습니다. 노쇼·취소·미제출에 따라 점수가 자동 조정되며, 캠페인 선정 시 고려 요소 중 하나로 활용됩니다.',
      ),
      sortOrder: 50,
    },
    update: { sortOrder: 50 },
  });
  await prisma.faq.upsert({
    where: { id: SEED_FAQ_PAID_SETTLE },
    create: {
      id: SEED_FAQ_PAID_SETTLE,
      questionKo: '기자단 캠페인 정산은 언제 진행되나요?',
      answerKo: faqAnswer(
        '운영팀 검수 완료(`under_review` → `completed`) 후 익월 말일에 일괄 지급됩니다. 신분증·통장사본 등 필요 서류는 선정 후 별도 안내드립니다.',
      ),
      sortOrder: 60,
    },
    update: { sortOrder: 60 },
  });
  await prisma.faq.upsert({
    where: { id: SEED_FAQ_ACCOUNT },
    create: {
      id: SEED_FAQ_ACCOUNT,
      questionKo: '카카오 계정으로 가입했는데 이메일이 등록되어 있지 않아요.',
      answerKo: faqAnswer(
        '카카오에서 이메일을 받지 못한 경우 시스템이 임시 이메일을 발급합니다. 마이페이지 > 개인정보에서 실제 이메일을 등록해주세요.',
      ),
      sortOrder: 70,
    },
    update: { sortOrder: 70 },
  });

  // Inquiries — sample submissions, one with reply.
  //
  // 접수일(createdAt)을 문의마다 다르게 못박는다. 안 주면 전부 시드를 돌린
  // 시각으로 들어가 같은 날짜가 되고, 어드민 목록의 접수일 정렬(오래된 순 ↔
  // 최신순)을 눌러도 순서가 바뀌지 않아 확인이 안 된다. 답변 완료 건은
  // createdAt < repliedAt이 되도록 맞춰 뒀다.
  //
  // update에도 넣는다 — 이미 시드가 들어간 개발 DB에서 `pnpm db:seed`만 다시
  // 돌려 날짜를 교정할 수 있어야 한다(reset 없이).
  //
  // 접수 순서와 답변까지 걸린 시간은 원래 값 그대로다(가장 오래된 것이 3주 전,
  // 가장 최근 미답변이 어제).
  const SEED_INQ_MINJI_ANSWERED = '00000000-0000-0000-0000-000000000420';
  const SEED_INQ_SEOJUN_PENDING = '00000000-0000-0000-0000-000000000421';
  await prisma.inquiry.upsert({
    where: { id: SEED_INQ_MINJI_ANSWERED },
    create: {
      id: SEED_INQ_MINJI_ANSWERED,
      authorId: SEED_INF_MINJI_ID,
      category: 'campaign_apply',
      title: '신청 후에 인스타그램 URL을 변경하고 싶어요',
      body: '실수로 잘못된 인스타그램 URL을 입력했습니다. 변경 가능할까요?',
      createdAt: kstAt(-21, '18:12'),
      replyBody:
        '안녕하세요, 마이페이지 > 개인정보에서 SNS URL을 직접 수정하실 수 있습니다. 변경 후 다시 확인해주세요!',
      repliedAt: kstAt(-17, '19:00'),
      repliedById: SEED_ADMIN_ID,
    },
    update: { createdAt: kstAt(-21, '18:12'), repliedAt: kstAt(-17, '19:00') },
  });
  await prisma.inquiry.upsert({
    where: { id: SEED_INQ_SEOJUN_PENDING },
    create: {
      id: SEED_INQ_SEOJUN_PENDING,
      authorId: SEED_INF_SEOJUN_ID,
      category: 'return_content',
      title: '리턴 콘텐츠를 재제출해야 하는데 방법을 모르겠어요',
      body: '검수 거절 사유를 반영한 새 글을 올렸는데, 같은 신청에 다시 URL을 등록하면 되나요?',
      createdAt: kstAt(-9, '11:35'),
    },
    update: { createdAt: kstAt(-9, '11:35') },
  });

  // Round 2 inquiries — covers campaign_progress / account / etc categories
  // so every InquiryCategory value has at least one demo entry.
  const SEED_INQ_JIEUN_CAMPAIGN_PROGRESS = '00000000-0000-0000-0000-000000000422';
  const SEED_INQ_JIHO_ETC = '00000000-0000-0000-0000-000000000423';
  const SEED_INQ_MINJI_ACCOUNT = '00000000-0000-0000-0000-000000000424';
  const SEED_INQ_SEOJUN_CAMPAIGN_PROGRESS = '00000000-0000-0000-0000-000000000425';
  await prisma.inquiry.upsert({
    where: { id: SEED_INQ_JIEUN_CAMPAIGN_PROGRESS },
    create: {
      id: SEED_INQ_JIEUN_CAMPAIGN_PROGRESS,
      authorId: SEED_INF_JIEUN_ID,
      category: 'booking_change',
      title: '선정됐는데 이용일 변경이 가능한지 궁금합니다',
      // 본문의 날짜도 접수일과 같이 움직인다 — 고정 날짜면 접수일보다 몇 달 앞선
      // 일정을 묻는 글이 된다.
      body: `나트랑 차량 투어에 선정됐는데, 개인 일정 때문에 ${kstMonthDay(dayFromToday(5))}이 어렵습니다. 일정 변경이 가능할까요?`,
      createdAt: kstAt(-20, '23:40'),
      replyBody:
        '안녕하세요. 캠페인별로 일정 조정 가능 여부가 다르며, 해당 캠페인은 1회 한해 ±3일 이내 조정 가능합니다. 운영팀에 변경 희망일 알려주시면 안내드릴게요.',
      repliedAt: kstAt(-18, '17:30'),
      repliedById: SEED_ADMIN_ID,
    },
    update: {
      body: `나트랑 차량 투어에 선정됐는데, 개인 일정 때문에 ${kstMonthDay(dayFromToday(5))}이 어렵습니다. 일정 변경이 가능할까요?`,
      createdAt: kstAt(-20, '23:40'),
      repliedAt: kstAt(-18, '17:30'),
    },
  });
  await prisma.inquiry.upsert({
    where: { id: SEED_INQ_JIHO_ETC },
    create: {
      id: SEED_INQ_JIHO_ETC,
      authorId: SEED_INF_JIHO_ID,
      category: 'etc',
      title: '서비스 이용 관련 일반 문의',
      body: '캠페인 모집 알림을 카카오톡으로 받을 수 있는지 궁금합니다.',
      createdAt: kstAt(-5, '20:20'),
    },
    update: { createdAt: kstAt(-5, '20:20') },
  });
  await prisma.inquiry.upsert({
    where: { id: SEED_INQ_MINJI_ACCOUNT },
    create: {
      id: SEED_INQ_MINJI_ACCOUNT,
      authorId: SEED_INF_MINJI_ID,
      category: 'account',
      title: '비밀번호를 잊어버렸어요',
      body: '비밀번호 재설정 메일이 안 와요. 카카오로 가입한 계정인지 확인 부탁드립니다.',
      createdAt: kstAt(-20, '07:05'),
      replyBody:
        '확인 결과 카카오 OAuth로 가입된 계정이며, 별도 비밀번호가 없습니다. 카카오 로그인 버튼으로 다시 로그인해주세요.',
      repliedAt: kstAt(-19, '12:15'),
      repliedById: SEED_ADMIN_ID,
    },
    update: { createdAt: kstAt(-20, '07:05'), repliedAt: kstAt(-19, '12:15') },
  });
  await prisma.inquiry.upsert({
    where: { id: SEED_INQ_SEOJUN_CAMPAIGN_PROGRESS },
    create: {
      id: SEED_INQ_SEOJUN_CAMPAIGN_PROGRESS,
      authorId: SEED_INF_SEOJUN_ID,
      category: 'experience_use',
      title: '체험 당일 비가 와도 진행되나요?',
      body: '바나힐 야간 라이트 페스타에 선정됐는데, 우천 시 일정이 어떻게 되는지 안내 부탁드립니다.',
      createdAt: kstAt(-1, '15:48'),
    },
    update: { createdAt: kstAt(-1, '15:48') },
  });

  // Demo-account-tied data — looked up by email so the static seed and the
  // dynamically-provisioned demo accounts (pnpm db:bootstrap:accounts) can
  // share rows without hard-coding Supabase-generated UUIDs.
  console.log('Seeding demo-account data…');
  const demoInfluencer = await prisma.profile.findUnique({
    where: { email: 'demo-influencer@example.com' },
  });
  const demoAdmin = await prisma.profile.findUnique({
    where: { email: 'demo-admin@example.com' },
  });

  if (!demoInfluencer) {
    console.warn(
      '  ⚠️  demo-influencer@example.com 프로필을 찾지 못해 demo 데이터 생성을 건너뜁니다. ' +
        '`pnpm db:bootstrap:accounts` 이후 다시 시드해주세요.',
    );
  } else {
    await prisma.influencer.upsert({
      where: { id: demoInfluencer.id },
      create: {
        id: demoInfluencer.id,
        blogUrl: 'https://blog.naver.com/demo_influencer',
        instagramUrl: 'https://instagram.com/demo_influencer',
        blogVisitors: 320,
        blogIndex: 850,
        instagramFollowers: 2200,
        avgViews: 1100,
        mannerScore: 88,
      },
      update: {},
    });

    // 3개 신청 — /me 3-탭 모두 데이터가 차도록 매핑.
    //  TOUR(selected)  → 선정된
    //  SPA(pending)    → 신청한 (+ 이용 시간 수집 케이스)
    //  PAID(completed) → 완료한 (RC 승인 동반)
    await prisma.application.upsert({
      where: { id: SEED_DEMO_APP_TOUR_ID },
      create: {
        id: SEED_DEMO_APP_TOUR_ID,
        campaignId: SEED_CMP_TOUR_ID,
        influencerId: demoInfluencer.id,
        visitDate: dayFromToday(17),
        numAdults: 2,
        numChildren: 1,
        status: 'selected',
      },
      // 마감을 명시적으로 비운다. 개발 중 이 행을 리턴 대기까지 밀었다가 되돌리면
      // 마감만 남는 경우가 있는데(되돌리기가 항상 짝을 맞춰 주지는 않는다), 선정
      // 단계에 마감이 남아 있으면 마감일 정렬에서 아직 오지도 않은 건이 끼어든다.
      // 상태를 되돌리는 것과 같은 의도다.
      update: { status: 'selected', contentDueAt: null, visitDate: dayFromToday(17) },
    });
    await prisma.application.upsert({
      where: { id: SEED_DEMO_APP_SPA_ID },
      create: {
        id: SEED_DEMO_APP_SPA_ID,
        campaignId: SEED_CMP_SPA_ID,
        influencerId: demoInfluencer.id,
        visitDate: dayFromToday(10),
        applicantTime: '15:00',
        numAdults: 1,
        numChildren: 0,
        status: 'pending',
      },
      update: { status: 'pending', visitDate: dayFromToday(10) },
    });
    // 「이력」 창 예시 건. 선정 → 확정정보 제출·반려·재제출·승인 → 발행일 변경 →
    // 리턴 반려·재제출 → 승인까지 전 구간을 거친 것으로 둔다.
    const demoPaidConfirmAnswers = asJson([
      {
        fieldId: 'seed-paid-confirm-address',
        kind: 'text',
        text: '서울시 강남구 테헤란로 123, 4층 (06234)',
      },
    ]);
    // 마감은 손으로 적지 않는다 — 예전 상수는 발행 가능일의 파생값과 하루 어긋나
    // 있었고, 그 차이만으로 앱이 이 행을 「관리자가 옮긴 마감」으로 읽는다.
    //
    // 이 건의 날짜는 **전부 한 덩어리로 움직인다** — 신청(33일 전)부터 리턴 승인(어제)까지
    // 사건 사이 간격을 그대로 두어야 「이틀 뒤로」·「한 주 더」 같은 요청 사유와 날짜가
    // 맞는다. 발행 가능일은 9일 전, 마감은 그 9일 뒤인 오늘이다.
    const demoPaidVisit = dayFromToday(-9);
    await prisma.application.upsert({
      where: { id: SEED_DEMO_APP_PAID_ID },
      create: {
        id: SEED_DEMO_APP_PAID_ID,
        campaignId: SEED_CMP_PAID_ID,
        influencerId: demoInfluencer.id,
        appliedAt: kstAt(-33, '10:00'),
        visitDate: demoPaidVisit,
        numAdults: 0,
        numChildren: 0,
        status: 'completed',
        confirmedAt: kstAt(-27, '10:00'),
        confirmationAnswers: demoPaidConfirmAnswers,
        confirmationReviewStatus: 'approved',
        confirmationReviewedAt: kstAt(-25, '11:00'),
        contentDueAt: contentDueAtFromVisitDate(demoPaidVisit),
      },
      update: {
        status: 'completed',
        appliedAt: kstAt(-33, '10:00'),
        visitDate: demoPaidVisit,
        confirmedAt: kstAt(-27, '10:00'),
        confirmationAnswers: demoPaidConfirmAnswers,
        confirmationReviewStatus: 'approved',
        confirmationReviewedAt: kstAt(-25, '11:00'),
        contentDueAt: contentDueAtFromVisitDate(demoPaidVisit),
      },
    });
    await prisma.returnContent.upsert({
      where: { id: SEED_DEMO_RC_PAID_ID },
      create: {
        id: SEED_DEMO_RC_PAID_ID,
        applicationId: SEED_DEMO_APP_PAID_ID,
        links: asJson([
          {
            url: 'https://blog.naver.com/demo_influencer/nhatrang-vehicle-paid',
            bannerInserted: true,
            captures: [],
          },
        ]),
        status: 'approved',
        // 마감은 오늘 24:00(KST) — 그 전에 낸 2차 제출이다.
        submittedAt: kstAt(-2, '11:00'),
        reviewedAt: kstAt(-1, '17:00'),
      },
      update: {
        status: 'approved',
        submittedAt: kstAt(-2, '11:00'),
        reviewedAt: kstAt(-1, '17:00'),
      },
    });

    // 원고료 지급 체험단 — 리턴 대기. 제출 화면에 원고료 배너·동의서·서류 3종과 체험
    // 사진·영상 칸이 함께 보인다. 실제로 서류를 올려 제출하면 어드민 검수 → 제출 완료 →
    // 지급 완료까지 직접 밟아 볼 수 있다.
    const demoFeeSpaVisit = dayFromToday(-2);
    await prisma.application.upsert({
      where: { id: SEED_DEMO_APP_FEE_SPA_ID },
      create: {
        id: SEED_DEMO_APP_FEE_SPA_ID,
        campaignId: SEED_CMP_FEE_SPA_ID,
        influencerId: demoInfluencer.id,
        appliedAt: appliedBefore(demoFeeSpaVisit, 9),
        visitDate: demoFeeSpaVisit,
        numAdults: 2,
        numChildren: 0,
        status: 'awaiting_return',
        confirmedAt: kstAt(-6, '10:00'),
        contentDueAt: contentDueAtFromVisitDate(demoFeeSpaVisit),
      },
      update: {
        status: 'awaiting_return',
        visitDate: demoFeeSpaVisit,
        confirmedAt: kstAt(-6, '10:00'),
        contentDueAt: contentDueAtFromVisitDate(demoFeeSpaVisit),
      },
    });
    // 원고료 지급 PRO — 검수 승인 뒤 지급 대기(제출 완료). 마이페이지의 「제출 완료」
    // 뱃지·지급 준비 안내와 어드민 [지급 완료 처리] 버튼을 확인한다.
    const demoFeeProVisit = dayFromToday(-10);
    await prisma.application.upsert({
      where: { id: SEED_DEMO_APP_FEE_PRO_ID },
      create: {
        id: SEED_DEMO_APP_FEE_PRO_ID,
        campaignId: SEED_CMP_FEE_PRO_ID,
        influencerId: demoInfluencer.id,
        appliedAt: appliedBefore(demoFeeProVisit, 9),
        visitDate: demoFeeProVisit,
        numAdults: 2,
        numChildren: 0,
        status: 'completed',
        confirmedAt: kstAt(-14, '10:00'),
        contentDueAt: contentDueAtFromVisitDate(demoFeeProVisit),
      },
      update: {
        status: 'completed',
        visitDate: demoFeeProVisit,
        confirmedAt: kstAt(-14, '10:00'),
        contentDueAt: contentDueAtFromVisitDate(demoFeeProVisit),
      },
    });
    await prisma.returnContent.upsert({
      where: { id: SEED_DEMO_RC_FEE_PRO_ID },
      create: {
        id: SEED_DEMO_RC_FEE_PRO_ID,
        applicationId: SEED_DEMO_APP_FEE_PRO_ID,
        links: asJson([
          {
            url: 'https://blog.naver.com/demo_influencer/danang-pool-villa',
            bannerInserted: true,
            captures: [],
          },
        ]),
        status: 'approved',
        submittedAt: kstAt(-5, '11:00'),
        reviewedAt: kstAt(-3, '15:00'),
      },
      update: {
        status: 'approved',
        submittedAt: kstAt(-5, '11:00'),
        reviewedAt: kstAt(-3, '15:00'),
      },
    });

    // 지난 제출(1차) — 반려되어 밀려난 회차. 이게 있어야 현재 제출이 2차가 되고
    // 「이력」 창에 「지난 제출 기록」 섹션이 뜬다(attempt는 이력 건수에서 파생된다).
    await prisma.returnContentHistory.upsert({
      where: { id: SEED_DEMO_RCH_PAID_ID },
      create: {
        id: SEED_DEMO_RCH_PAID_ID,
        applicationId: SEED_DEMO_APP_PAID_ID,
        attempt: 1,
        links: asJson([
          {
            url: 'https://blog.naver.com/demo_influencer/nhatrang-vehicle-draft',
            bannerInserted: false,
            captures: [],
          },
        ]),
        submittedAt: kstAt(-6, '14:00'),
        reviewStatus: 'rejected',
        reviewNote:
          '본문에 협찬 표기가 누락되어 있습니다. 공정위 가이드에 맞춰 보강 후 재제출 부탁드립니다.',
        reviewedAt: kstAt(-4, '11:00'),
      },
      update: { submittedAt: kstAt(-6, '14:00'), reviewedAt: kstAt(-4, '11:00') },
    });

    // 변경 이력 — 「이력」 창의 두 섹션을 채운다.
    //   변경 이력          : 신청 수정 · 일정 변경(승인/거절) · 업체 조정 · 이용 불가 안내
    //   확정 정보 제출 기록 : 재제출 요청 → 재제출(값 변경) → 승인
    // 확정 정보 줄은 창 안에서 「변경 이력」이 아니라 전용 섹션이 값 단위로 그린다
    // (isConfirmationChange).
    const demoChanges = [
      {
        id: SEED_DEMO_CHG_EDIT,
        type: 'application_edit' as const,
        status: 'approved' as const,
        before: asJson({ phone: '010-1111-2222' }),
        after: asJson({ phone: '010-3333-4444' }),
        createdAt: kstAt(-32, '13:00'),
      },
      {
        id: SEED_DEMO_CHG_CONFIRM_REJECT,
        type: 'confirmation_review' as const,
        status: 'rejected' as const,
        rejectReason:
          '정산용 주소에 상세주소(동·호수)가 빠져 있습니다. 세금계산서 발행이 가능한 전체 주소로 다시 입력해주세요.',
        actorName: '운영자',
        actedAt: kstAt(-27, '17:00'),
        createdAt: kstAt(-27, '17:00'),
      },
      {
        id: SEED_DEMO_CHG_CONFIRM_EDIT,
        type: 'confirmation_edit' as const,
        status: 'approved' as const,
        before: asJson({
          confirmationAnswers: [
            {
              fieldId: 'seed-paid-confirm-address',
              kind: 'text',
              text: '서울시 강남구 테헤란로 123',
            },
          ],
        }),
        after: asJson({
          confirmationAnswers: [
            {
              fieldId: 'seed-paid-confirm-address',
              kind: 'text',
              text: '서울시 강남구 테헤란로 123, 4층 (06234)',
            },
          ],
        }),
        createdAt: kstAt(-26, '11:00'),
      },
      {
        id: SEED_DEMO_CHG_CONFIRM_APPROVE,
        type: 'confirmation_review' as const,
        status: 'approved' as const,
        actorName: '운영자',
        actedAt: kstAt(-25, '11:00'),
        createdAt: kstAt(-25, '11:00'),
      },
      {
        id: SEED_DEMO_CHG_SCHEDULE_OK,
        type: 'schedule_change_request' as const,
        status: 'approved' as const,
        before: asJson({ visitDate: dayStringFromToday(-11) }),
        after: asJson({ visitDate: dayStringFromToday(-9) }),
        confirmedVisitDate: dayFromToday(-9),
        reason: '촬영 일정이 겹쳐 이틀 뒤로 옮기고 싶습니다.',
        actorName: '운영자',
        actedAt: kstAt(-22, '15:00'),
        createdAt: kstAt(-22, '10:00'),
      },
      {
        id: SEED_DEMO_CHG_SCHEDULE_NO,
        type: 'schedule_change_request' as const,
        status: 'rejected' as const,
        before: asJson({ visitDate: dayStringFromToday(-9) }),
        after: asJson({ visitDate: dayStringFromToday(-1) }),
        reason: '개인 사정으로 한 주 더 미루고 싶습니다.',
        rejectReason: '해당 주에는 업체 콘텐츠 일정이 마감되어 발행일을 더 미루기 어렵습니다.',
        actorName: '운영자',
        actedAt: kstAt(-20, '16:00'),
        createdAt: kstAt(-20, '11:00'),
      },
      {
        id: SEED_DEMO_CHG_ADJUST,
        type: 'schedule_adjust' as const,
        status: 'approved' as const,
        // 인플루언서 요청(위 -11 → -9)보다 **앞선** 업체 조정이다. 같은 날짜를
        // before/after에 넣으면 이력에 「06-12 → 06-12」처럼 떠서 무엇이 바뀐 건지 모른다.
        before: asJson({ visitDate: dayStringFromToday(-13) }),
        after: asJson({ visitDate: dayStringFromToday(-11) }),
        confirmedVisitDate: dayFromToday(-11),
        // requestedByInfluencer=false → 「발행 가능일 조정 (업체 사정)」으로 표기된다.
        actorName: '운영자',
        actedAt: kstAt(-24, '14:00'),
        createdAt: kstAt(-24, '14:00'),
      },
      {
        id: SEED_DEMO_CHG_UNAVAILABLE,
        type: 'unavailable_notice' as const,
        status: 'approved' as const,
        reason:
          '업체 내부 사정으로 원고 게재 채널이 일시 점검에 들어갔습니다. 발행 전 안내드립니다.',
        actorName: '운영자',
        actedAt: kstAt(-16, '10:00'),
        createdAt: kstAt(-16, '10:00'),
      },
    ];
    for (const c of demoChanges) {
      const { id, ...rest } = c;
      await prisma.applicationChange.upsert({
        where: { id },
        create: { id, applicationId: SEED_DEMO_APP_PAID_ID, ...rest },
        update: rest,
      });
    }

    // 2건 1:1 문의 — 답변 완료 / 답변 대기 각각 보유.
    await prisma.inquiry.upsert({
      where: { id: SEED_DEMO_INQ_PROGRESS_ID },
      create: {
        id: SEED_DEMO_INQ_PROGRESS_ID,
        authorId: demoInfluencer.id,
        category: 'booking_change',
        title: '선정된 캠페인의 이용 인원을 변경할 수 있나요?',
        body: '바나힐 투어에 가족 단위로 신청했는데, 인원이 한 명 추가로 같이 가고 싶습니다. 변경 가능한가요?',
        createdAt: kstAt(-10, '10:10'),
        ...(demoAdmin
          ? {
              replyBody:
                '안녕하세요. 인원 변경은 캠페인 종류·정원 여부에 따라 다릅니다. 해당 캠페인은 1인 추가 가능 (추가 비용 없음). 마이페이지 신청 상세에서 변경 요청 부탁드립니다.',
              repliedAt: kstAt(-9, '14:20'),
              repliedById: demoAdmin.id,
            }
          : {}),
      },
      update: {
        createdAt: kstAt(-10, '10:10'),
        ...(demoAdmin ? { repliedAt: kstAt(-9, '14:20') } : {}),
      },
    });
    await prisma.inquiry.upsert({
      where: { id: SEED_DEMO_INQ_ACCOUNT_ID },
      create: {
        id: SEED_DEMO_INQ_ACCOUNT_ID,
        authorId: demoInfluencer.id,
        category: 'account',
        title: '연락처 변경은 어디에서 하나요?',
        body: '신청 시 입력한 연락처가 잘못 입력된 것 같습니다. 어디서 수정할 수 있나요?',
        createdAt: kstAt(-3, '00:03'),
      },
      update: { createdAt: kstAt(-3, '00:03') },
    });
  }

  console.log('Seed completed.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
