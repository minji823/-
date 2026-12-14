-- ============================================================================
-- Row Level Security (RLS) — defense in depth
-- ============================================================================
-- This file is idempotent. Re-run via `pnpm db:bootstrap` whenever changed.
--
-- Threat model: the anon publishable key is effectively public (shipped in
-- the browser bundle). Without RLS, anyone could `supabase.from('influencers')
-- .select('*')` from the console and read manner scores. With RLS, only the
-- rows + columns each policy permits are returned.
--
-- App code (Server Actions, Route Handlers) goes through Prisma, which
-- connects with the `postgres` role and bypasses RLS. RLS therefore only
-- affects direct supabase-js usage from the browser. Server-side permission
-- checks (requireAdmin, canManageCampaign) remain the primary line of defense.
--
-- Convention: only ALLOW policies are written. With RLS enabled and no
-- matching policy, the operation is denied by default.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------

-- Returns the role of the currently authenticated user, or NULL if anonymous.
-- STABLE so PostgreSQL caches the result per statement.
CREATE OR REPLACE FUNCTION public.current_role()
RETURNS public."Role"
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.current_role() = 'admin'::public."Role"
$$;


-- ---------------------------------------------------------------------------
-- 컬럼 단위 SELECT 차단 헬퍼
-- ---------------------------------------------------------------------------
-- 지정한 컬럼만 빼고 authenticated 에게 SELECT 를 다시 부여한다. 허용 목록을 손으로
-- 적지 않고 카탈로그에서 만들기 때문에 막을 컬럼만 호출부에 적으면 된다(반대로 두면
-- 컬럼을 추가할 때마다 이 파일을 고쳐야 하고, 빠뜨리면 조용히 안 보이게 된다).
--
-- **단, 허용 목록은 "실행 시점"의 카탈로그 스냅샷이다.** 컬럼을 추가하면 자동으로
-- 허용되는 게 아니라 **이 파일을 다시 돌려야** 허용 쪽에 들어간다 — 2026-09-18
-- `contact_email`을 더하고 재실행을 건너뛰었더니 그 컬럼만 authenticated 에게
-- 막혀 있었다. 그래서 **profiles/applications 등 여기 걸린 테이블에 컬럼을 더하는
-- 마이그레이션은 `pnpm db:bootstrap:rls`를 함께 돌린다.** 정책을 안 고쳤어도
-- 그렇다 — 재적용은 언제나 안전하다(매번 회수 후 재부여).
--
-- 조용히 어긋나므로 눈으로 확인하지 말고 권한을 직접 묻는다:
--   SELECT has_column_privilege('authenticated','public.profiles','<col>','SELECT');
--
-- p_roles: 막을 역할. 기본은 authenticated뿐이다. anon에게도 행이 열린 테이블(공개 캠페인·
-- 인증 브랜드)은 anon도 함께 넘긴다(2026-11-30 — 사업자등록번호가 anon에게 읽혔다).
-- 한 테이블은 **한 번만** 부른다: 부를 때마다 회수 후 재부여라 마지막 호출이 앞의 것을 덮는다.
--
-- 인자 수를 늘린 판이라 옛 2인자 판을 먼저 지운다 — 둘이 공존하면 2인자 호출이 어느 쪽인지
-- 모호해 실패한다.
DROP FUNCTION IF EXISTS public.restrict_select_columns(text, text[]);
CREATE OR REPLACE FUNCTION public.restrict_select_columns(
  p_table text,
  p_denied text[],
  p_roles text[] DEFAULT ARRAY['authenticated']
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  cols text;
  r text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO cols
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = p_table
     AND NOT (column_name = ANY (p_denied));

  FOREACH r IN ARRAY p_roles LOOP
    -- 이 테이블에 SELECT 권한이 전혀 없던 역할은 건너뛴다 — "막는" 함수가 권한을 새로 주면
    -- 안 된다(Supabase 프로젝트마다 anon 기본 GRANT가 다르다: 운영은 있고 개발은 없다).
    -- 테이블 권한 또는 컬럼 권한이 하나라도 있으면(이미 제한된 재실행 포함) 다시 맞춘다.
    IF NOT has_any_column_privilege(r, format('public.%I', p_table), 'SELECT') THEN
      CONTINUE;
    END IF;
    EXECUTE format('REVOKE SELECT ON public.%I FROM %I', p_table, r);
    IF cols IS NOT NULL THEN
      EXECUTE format('GRANT SELECT (%s) ON public.%I TO %I', cols, p_table, r);
    END IF;
  END LOOP;
END;
$$;


-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_self_read" ON public.profiles;
DROP POLICY IF EXISTS "profiles_admin_read" ON public.profiles;

-- Authenticated user can read their own profile (used for "who am I" checks).
CREATE POLICY "profiles_self_read" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY "profiles_admin_read" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- Admin-only / archived-PII columns must never be readable via the anon
-- publishable key, even by the row owner (RLS grants the whole row, so
-- profiles_self_read would otherwise expose an admin's memo/blacklist note
-- about the user, and a withdrawn user's archived contact info). RLS is
-- column-blind, so enforce column-level here. Legitimate reads all go through
-- Prisma (postgres superuser), which bypasses both RLS and these grants, so
-- admin features are unaffected.
--
-- **`GRANT SELECT ON <table>` + `REVOKE SELECT (col)` 조합은 동작하지 않는다.**
-- 2026-09-17 실측: 그렇게 적용해도 has_column_privilege(...,'admin_memo','SELECT')가
-- 계속 true였다. PostgreSQL에서 테이블 레벨 권한은 모든 컬럼을 덮고, 컬럼 레벨 REVOKE는
-- 그 테이블 권한을 쪼개지 못하기 때문이다. 유일한 방법은 **테이블 권한을 회수하고
-- 허용할 컬럼만 다시 부여**하는 것이다.
SELECT public.restrict_select_columns(
  'profiles',
  ARRAY['admin_memo', 'blacklisted_at', 'blacklist_reason', 'deleted_email', 'deleted_phone']
);


-- ---------------------------------------------------------------------------
-- influencers
-- ---------------------------------------------------------------------------
ALTER TABLE public.influencers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "influencers_admin_read" ON public.influencers;

-- Influencers can NOT read their own row via supabase-js — that would expose
-- manner_score. Server-side code fetches their data via Prisma and never
-- includes manner_score in the response (see PublicApplicationView).
CREATE POLICY "influencers_admin_read" ON public.influencers
  FOR SELECT TO authenticated
  USING (public.is_admin());


-- ---------------------------------------------------------------------------
-- brands
-- ---------------------------------------------------------------------------
ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "brands_self_read" ON public.brands;
DROP POLICY IF EXISTS "brands_verified_public_read" ON public.brands;
DROP POLICY IF EXISTS "brands_admin_read" ON public.brands;

-- Brand sees its own row (incl. verified flag, business_registration_no).
CREATE POLICY "brands_self_read" ON public.brands
  FOR SELECT TO authenticated
  USING (id = auth.uid());

-- Public-facing: campaign cards show brand name + logo. Only verified brands
-- are exposed. business_registration_no is sensitive — server code that joins
-- via Prisma must omit it from anon-visible DTOs.
CREATE POLICY "brands_verified_public_read" ON public.brands
  FOR SELECT TO anon, authenticated
  USING (verified = true);

CREATE POLICY "brands_admin_read" ON public.brands
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 위 공개 정책이 인증 브랜드 행 전체를 anon에게도 내준다. 사업자등록번호는 화면 어디에도
-- 쓰이지 않는 민감 정보라 컬럼 단위로 막는다(브랜드 본인·관리자는 서버가 Prisma로 읽는다).
SELECT public.restrict_select_columns(
  'brands', ARRAY['business_registration_no'], ARRAY['anon', 'authenticated']
);


-- ---------------------------------------------------------------------------
-- campaigns
-- ---------------------------------------------------------------------------
ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaigns_public_read_active" ON public.campaigns;
DROP POLICY IF EXISTS "campaigns_brand_read_own" ON public.campaigns;
DROP POLICY IF EXISTS "campaigns_admin_read" ON public.campaigns;

-- Public homepage shows active (and closed, for archive) campaigns to anyone,
-- but only when the owner has published them (is_visible). Soft-deleted
-- campaigns (deleted_at set) are hidden. Mirrors the server-side query filter
-- in queries/campaigns.ts — this is the 2차 방어선 for the anon key.
CREATE POLICY "campaigns_public_read_active" ON public.campaigns
  FOR SELECT TO anon, authenticated
  USING (status IN ('active', 'closed') AND is_visible AND deleted_at IS NULL);

-- Brand sees own campaigns at any stage (pending_review, rejected, …),
-- except soft-deleted ones.
CREATE POLICY "campaigns_brand_read_own" ON public.campaigns
  FOR SELECT TO authenticated
  USING (brand_id = auth.uid() AND deleted_at IS NULL);

CREATE POLICY "campaigns_admin_read" ON public.campaigns
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 예약 요청 설정은 운영팀 내부 값이다(예약 담당자·참여 여부·시트 분류 — 쓰기도 관리자만).
-- 공개 정책이 행 전체를 anon에게 내주므로 컬럼 단위로 막는다.
SELECT public.restrict_select_columns(
  'campaigns',
  ARRAY['reservation_manager_id', 'reservation_opt_out', 'reservation_sheet_category'],
  ARRAY['anon', 'authenticated']
);


-- ---------------------------------------------------------------------------
-- applications
-- ---------------------------------------------------------------------------
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "applications_self_read" ON public.applications;
DROP POLICY IF EXISTS "applications_brand_read_own_campaigns" ON public.applications;
DROP POLICY IF EXISTS "applications_admin_read" ON public.applications;

-- Influencer reads their own applications.
CREATE POLICY "applications_self_read" ON public.applications
  FOR SELECT TO authenticated
  USING (influencer_id = auth.uid());

-- Brand reads applications to their own campaigns.
CREATE POLICY "applications_brand_read_own_campaigns" ON public.applications
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = applications.campaign_id
        AND c.brand_id = auth.uid()
    )
  );

CREATE POLICY "applications_admin_read" ON public.applications
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 관리자 전용 컬럼. 위 applications_self_read가 인플루언서에게 **자기 행 전체**를
-- 내주는데 RLS는 컬럼을 가리지 못하므로 여기서 컬럼 단위로 막는다 — profiles의
-- admin_memo와 같은 사정·같은 처방이다.
-- 확정 정보 답변·재제출 사유도 막는다(2026-11-30). 확정 정보는 입점사에게 보이지 않는데
-- (features.md) 위 applications_brand_read_own_campaigns가 자사 캠페인 지원건 행 전체를
-- 내주어, 입점사가 공개 키 + 자기 세션으로 PostgREST를 직접 부르면 읽혔다. 서버 DTO
-- (toReviewViews)에서 뺀 것과 같은 기준이다. 본인도 PostgREST로는 못 읽지만 앱은 이
-- 테이블을 브라우저에서 직접 조회하지 않는다(전부 서버 경유).
SELECT public.restrict_select_columns(
  'applications',
  ARRAY['admin_memo', 'confirmation_answers', 'confirmation_review_note'],
  -- anon은 이 테이블에 행 정책이 없어 0행이지만, Supabase 기본 GRANT가 테이블 권한을 주므로
  -- 컬럼도 함께 막는다(정책이 실수로 열려도 이 컬럼은 새지 않게).
  ARRAY['anon', 'authenticated']
);


-- ---------------------------------------------------------------------------
-- return_contents
-- ---------------------------------------------------------------------------
ALTER TABLE public.return_contents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "return_contents_self_read" ON public.return_contents;
DROP POLICY IF EXISTS "return_contents_brand_read" ON public.return_contents;
DROP POLICY IF EXISTS "return_contents_admin_read" ON public.return_contents;

-- Influencer reads return content they submitted (own application).
CREATE POLICY "return_contents_self_read" ON public.return_contents
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = return_contents.application_id
        AND a.influencer_id = auth.uid()
    )
  );

-- Brand reads return content for their own campaigns' applications.
CREATE POLICY "return_contents_brand_read" ON public.return_contents
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.applications a
      JOIN public.campaigns c ON c.id = a.campaign_id
      WHERE a.id = return_contents.application_id
        AND c.brand_id = auth.uid()
    )
  );

CREATE POLICY "return_contents_admin_read" ON public.return_contents
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 운영자 전용 컬럼. return_contents_self_read가 제출자에게 **자기 행 전체**를
-- 내주는데 RLS는 컬럼을 가리지 못한다 — acked_at은 "관리자가 이 제출본을 알림
-- 목록에서 치웠다"는 내부 사실이고, 검수 결과와 혼동될 값이다(검수는 status·
-- reviewedAt이 말한다).
SELECT public.restrict_select_columns('return_contents', ARRAY['acked_at', 'acked_by_id']);


-- ---------------------------------------------------------------------------
-- return_content_history
--
-- Same three readers as return_contents. This table was added without policies,
-- which left every past submission (including private bucket paths for ID cards
-- and bank books) readable by anyone holding the anon publishable key.
-- ---------------------------------------------------------------------------
ALTER TABLE public.return_content_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "return_content_history_self_read" ON public.return_content_history;
DROP POLICY IF EXISTS "return_content_history_brand_read" ON public.return_content_history;
DROP POLICY IF EXISTS "return_content_history_admin_read" ON public.return_content_history;

-- Influencer reads their own past submissions.
CREATE POLICY "return_content_history_self_read" ON public.return_content_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = return_content_history.application_id
        AND a.influencer_id = auth.uid()
    )
  );

-- Brand reads past submissions for their own campaigns' applications.
CREATE POLICY "return_content_history_brand_read" ON public.return_content_history
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.applications a
      JOIN public.campaigns c ON c.id = a.campaign_id
      WHERE a.id = return_content_history.application_id
        AND c.brand_id = auth.uid()
    )
  );

CREATE POLICY "return_content_history_admin_read" ON public.return_content_history
  FOR SELECT TO authenticated
  USING (public.is_admin());


-- ---------------------------------------------------------------------------
-- application_notices (지원건 특이사항 안내)
--
-- Same three readers as return_contents, with one difference: the influencer
-- must not see soft-deleted rows. Deletion here is an admin retracting a notice
-- sent by mistake, so a retracted notice has to disappear from the applicant's
-- side too (the opposite of inquiries, where a user's own post must never
-- vanish silently).
-- ---------------------------------------------------------------------------
ALTER TABLE public.application_notices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "application_notices_self_read" ON public.application_notices;
DROP POLICY IF EXISTS "application_notices_brand_read" ON public.application_notices;
DROP POLICY IF EXISTS "application_notices_admin_read" ON public.application_notices;

-- Influencer reads notices on their own application, retracted ones excluded.
CREATE POLICY "application_notices_self_read" ON public.application_notices
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_notices.application_id
        AND a.influencer_id = auth.uid()
    )
  );

-- Brand reads notices on their own campaigns' applications (including their own
-- retracted ones — they are the sender side).
CREATE POLICY "application_notices_brand_read" ON public.application_notices
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.applications a
      JOIN public.campaigns c ON c.id = a.campaign_id
      WHERE a.id = application_notices.application_id
        AND c.brand_id = auth.uid()
    )
  );

CREATE POLICY "application_notices_admin_read" ON public.application_notices
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 처리자 이름·알림톡 발송 시각은 관리자 화면 전용이다(schema.prisma ApplicationNotice 주석).
-- 위 self_read가 인플루언서에게 자기 건의 행 전체를 내주므로 컬럼 단위로 막는다.
SELECT public.restrict_select_columns(
  'application_notices', ARRAY['actor_name', 'alimtalk_sent_at'], ARRAY['anon', 'authenticated']
);


-- ---------------------------------------------------------------------------
-- banners
-- ---------------------------------------------------------------------------
ALTER TABLE public.banners ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "banners_public_read_active" ON public.banners;
DROP POLICY IF EXISTS "banners_admin_read" ON public.banners;

-- Public homepage carousel reads active banners only.
CREATE POLICY "banners_public_read_active" ON public.banners
  FOR SELECT TO anon, authenticated
  USING (is_active = true);

-- Admin reads everything (including inactive) for the management page.
CREATE POLICY "banners_admin_read" ON public.banners
  FOR SELECT TO authenticated
  USING (public.is_admin());


-- ---------------------------------------------------------------------------
-- inquiries (1:1 문의)
-- ---------------------------------------------------------------------------
-- Author sees only their own; admin sees all. No public anon read.
-- Writes (create/update/delete) go through Server Actions only.
ALTER TABLE public.inquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inquiries_self_read" ON public.inquiries;
DROP POLICY IF EXISTS "inquiries_admin_read" ON public.inquiries;

CREATE POLICY "inquiries_self_read" ON public.inquiries
  FOR SELECT TO authenticated
  USING (author_id = auth.uid());

CREATE POLICY "inquiries_admin_read" ON public.inquiries
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 운영자 전용 컬럼. inquiries_self_read가 작성자에게 **자기 행 전체**를 내주는데
-- RLS는 컬럼을 가리지 못한다 — acked_at은 "관리자가 이 문의를 알림 목록에서
-- 치웠다"는 내부 사실이라, 답을 기다리는 사람이 읽을 값이 아니다.
SELECT public.restrict_select_columns('inquiries', ARRAY['acked_at', 'acked_by_id']);


-- ---------------------------------------------------------------------------
-- notices (공지사항)
-- ---------------------------------------------------------------------------
-- Public reads published only; admin reads everything (incl. drafts).
ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notices_public_read_published" ON public.notices;
DROP POLICY IF EXISTS "notices_admin_read" ON public.notices;

CREATE POLICY "notices_public_read_published" ON public.notices
  FOR SELECT TO anon, authenticated
  USING (is_published = true);

CREATE POLICY "notices_admin_read" ON public.notices
  FOR SELECT TO authenticated
  USING (public.is_admin());


-- ---------------------------------------------------------------------------
-- faqs
-- ---------------------------------------------------------------------------
ALTER TABLE public.faqs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "faqs_public_read_published" ON public.faqs;
DROP POLICY IF EXISTS "faqs_admin_read" ON public.faqs;

CREATE POLICY "faqs_public_read_published" ON public.faqs
  FOR SELECT TO anon, authenticated
  USING (is_published = true);

CREATE POLICY "faqs_admin_read" ON public.faqs
  FOR SELECT TO authenticated
  USING (public.is_admin());


-- ---------------------------------------------------------------------------
-- phone_verifications — 가입 OTP. 평문 코드라 외부 read 절대 금지.
-- 모든 read/write를 Server Action(postgres role 우회)으로만 수행.
-- ---------------------------------------------------------------------------
ALTER TABLE public.phone_verifications ENABLE ROW LEVEL SECURITY;

-- Intentionally no SELECT policies — anon/authenticated 모두 차단.


-- ---------------------------------------------------------------------------
-- home_carousels — admin-curated campaign carousels on the home page.
-- Public reads active carousels; admin reads everything (incl. inactive) for
-- the management page. Writes go through Server Actions only.
-- ---------------------------------------------------------------------------
ALTER TABLE public.home_carousels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "home_carousels_public_read_active" ON public.home_carousels;
DROP POLICY IF EXISTS "home_carousels_admin_read" ON public.home_carousels;

CREATE POLICY "home_carousels_public_read_active" ON public.home_carousels
  FOR SELECT TO anon, authenticated
  USING (is_active = true);

CREATE POLICY "home_carousels_admin_read" ON public.home_carousels
  FOR SELECT TO authenticated
  USING (public.is_admin());


-- ---------------------------------------------------------------------------
-- home_carousel_items — campaign pins inside a carousel. Public read is open
-- (the join holds no sensitive data; campaign visibility is enforced on the
-- campaigns table). Admin reads everything. Writes via Server Actions only.
-- ---------------------------------------------------------------------------
ALTER TABLE public.home_carousel_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "home_carousel_items_public_read" ON public.home_carousel_items;
DROP POLICY IF EXISTS "home_carousel_items_admin_read" ON public.home_carousel_items;

CREATE POLICY "home_carousel_items_public_read" ON public.home_carousel_items
  FOR SELECT TO anon, authenticated
  USING (true);

CREATE POLICY "home_carousel_items_admin_read" ON public.home_carousel_items
  FOR SELECT TO authenticated
  USING (public.is_admin());


-- ---------------------------------------------------------------------------
-- social_connections — OAuth-verified social links holding ENCRYPTED tokens.
-- Highly sensitive: no role may read this table directly. Enable RLS with
-- intentionally NO policies so anon/authenticated are fully denied; only
-- server code (Prisma/postgres, which bypasses RLS) ever touches it.
-- ---------------------------------------------------------------------------
ALTER TABLE public.social_connections ENABLE ROW LEVEL SECURITY;
-- Intentionally no policies — direct supabase-js access is denied for everyone.

-- ---------------------------------------------------------------------------
-- blog_ownerships — 네이버 블로그 소유권 인증 레코드. 모든 읽기/쓰기는 Server
-- Action(Prisma/postgres, RLS 우회) 경유. anon/authenticated 직접 접근 차단.
-- ---------------------------------------------------------------------------
ALTER TABLE public.blog_ownerships ENABLE ROW LEVEL SECURITY;
-- Intentionally no policies — direct supabase-js access is denied for everyone.

-- ---------------------------------------------------------------------------
-- member_audit_logs — 어드민 회원관리 변경 이력(매너온도 사유·메모·블랙리스트).
-- 관리자 전용 민감 정보. 모든 읽기/쓰기는 Server Action(Prisma/postgres, RLS
-- 우회) 경유. anon/authenticated 직접 접근 차단.
-- ---------------------------------------------------------------------------
ALTER TABLE public.member_audit_logs ENABLE ROW LEVEL SECURITY;
-- Intentionally no policies — direct supabase-js access is denied for everyone.

-- ---------------------------------------------------------------------------
-- application_changes — 지원내역 변경 이력 원장(수정·취소·일정 변경 요청·업체
-- 사정 처리). 인플루언서에게 보여줄 부분(내 요청 상태·거절 사유)이 있지만
-- 관리자 전용 필드(admin_note, actor_*)가 같은 행에 섞여 있어, 직접 조회를
-- 열면 컬럼 단위로 가릴 수 없다. 모든 읽기/쓰기는 Server Action(Prisma/postgres,
-- RLS 우회)이 DTO 경계에서 걸러 내보낸다. anon/authenticated 직접 접근 차단.
-- ---------------------------------------------------------------------------
ALTER TABLE public.application_changes ENABLE ROW LEVEL SECURITY;
-- Intentionally no policies — direct supabase-js access is denied for everyone.

-- ---------------------------------------------------------------------------
-- inquiry_reply_templates — 1:1 문의 답변 템플릿(운영팀 공용). 어드민만 읽는다.
-- 쓰기는 Server Action(Prisma/postgres, RLS 우회) 경유.
-- ---------------------------------------------------------------------------
ALTER TABLE public.inquiry_reply_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inquiry_reply_templates_admin_read" ON public.inquiry_reply_templates;

CREATE POLICY "inquiry_reply_templates_admin_read" ON public.inquiry_reply_templates
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ---------------------------------------------------------------------------
-- reservation_messages — Lark 운영방으로 나간 예약 요청·변경·취소 카드 원장.
-- 운영팀 내부 기록(예약 담당자·특이사항)이라 어드민만 읽는다. 인플루언서·입점사
-- 정책은 두지 않는다. 쓰기는 Server Action(Prisma/postgres, RLS 우회) 경유.
-- ---------------------------------------------------------------------------
ALTER TABLE public.reservation_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reservation_messages_admin_read" ON public.reservation_messages;

CREATE POLICY "reservation_messages_admin_read" ON public.reservation_messages
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ---------------------------------------------------------------------------
-- reservation_sheet_rows — 예약 현황 시트(협찬_캠페인허브)에 올린 줄의 기록과 「예약완료」
-- 사본. 운영팀 내부 기록이라 어드민만 읽는다. 쓰기는 Server Action·크론(Prisma) 경유.
-- ---------------------------------------------------------------------------
ALTER TABLE public.reservation_sheet_rows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reservation_sheet_rows_admin_read" ON public.reservation_sheet_rows;

CREATE POLICY "reservation_sheet_rows_admin_read" ON public.reservation_sheet_rows
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ---------------------------------------------------------------------------
-- reservation_lark_records — Lark Base 「캠페인허브_예약요청」에 만든 레코드의 id·링크와
-- 반영 대기 상태. 운영팀 내부 기록이라 어드민만 읽는다. 쓰기는 Server Action·크론(Prisma) 경유.
-- ---------------------------------------------------------------------------
ALTER TABLE public.reservation_lark_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reservation_lark_records_admin_read" ON public.reservation_lark_records;

CREATE POLICY "reservation_lark_records_admin_read" ON public.reservation_lark_records
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ---------------------------------------------------------------------------
-- reservation_managers — 예약 담당자(어드민 「예약 담당자」 메뉴). Lark open_id를 담은
-- 운영팀 내부 목록이라 어드민만 읽는다. 쓰기는 Server Action 경유.
-- ---------------------------------------------------------------------------
ALTER TABLE public.reservation_managers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reservation_managers_admin_read" ON public.reservation_managers;

CREATE POLICY "reservation_managers_admin_read" ON public.reservation_managers
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- ---------------------------------------------------------------------------
-- faq_categories — FAQ 대분류(메인페이지 이용 안내 위젯). 이름·순서만 담은 공개
-- 안내 데이터라 누구나 읽는다. 쓰기는 Server Action 경유.
-- ---------------------------------------------------------------------------
ALTER TABLE public.faq_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "faq_categories_public_read" ON public.faq_categories;

CREATE POLICY "faq_categories_public_read" ON public.faq_categories
  FOR SELECT TO anon, authenticated
  USING (true);

-- ---------------------------------------------------------------------------
-- site_settings — 사이트 전역 운영 토글(이용 안내 위젯 노출 등). 화면에 무엇이
-- 보이는지를 정할 뿐이라 공개 읽기. 쓰기는 Server Action 경유.
-- ---------------------------------------------------------------------------
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "site_settings_public_read" ON public.site_settings;

CREATE POLICY "site_settings_public_read" ON public.site_settings
  FOR SELECT TO anon, authenticated
  USING (true);
