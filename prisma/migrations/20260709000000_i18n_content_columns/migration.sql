CREATE TYPE "Locale" AS ENUM ('ko', 'en', 'vi');
ALTER TABLE "profiles" ADD COLUMN "locale" "Locale" NOT NULL DEFAULT 'ko';

ALTER TABLE "campaigns"
  ADD COLUMN "title_ko" TEXT,
  ADD COLUMN "title_en" TEXT,
  ADD COLUMN "title_vi" TEXT,
  ADD COLUMN "intro_ko" TEXT,
  ADD COLUMN "intro_en" TEXT,
  ADD COLUMN "intro_vi" TEXT,
  ADD COLUMN "business_name_ko" TEXT,
  ADD COLUMN "business_name_en" TEXT,
  ADD COLUMN "business_name_vi" TEXT,
  ADD COLUMN "requirements_body_ko" JSONB,
  ADD COLUMN "requirements_body_en" JSONB,
  ADD COLUMN "requirements_body_vi" JSONB,
  ADD COLUMN "benefits_body_ko" JSONB,
  ADD COLUMN "benefits_body_en" JSONB,
  ADD COLUMN "benefits_body_vi" JSONB,
  ADD COLUMN "content_guide_body_ko" JSONB,
  ADD COLUMN "content_guide_body_en" JSONB,
  ADD COLUMN "content_guide_body_vi" JSONB,
  ADD COLUMN "keywords_body_ko" JSONB,
  ADD COLUMN "keywords_body_en" JSONB,
  ADD COLUMN "keywords_body_vi" JSONB,
  ADD COLUMN "links_body_ko" JSONB,
  ADD COLUMN "links_body_en" JSONB,
  ADD COLUMN "links_body_vi" JSONB,
  ADD COLUMN "notice_body_ko" JSONB,
  ADD COLUMN "notice_body_en" JSONB,
  ADD COLUMN "notice_body_vi" JSONB;

UPDATE "campaigns" SET
  "title_ko" = "title",
  "intro_ko" = "intro",
  "business_name_ko" = "business_name",
  "requirements_body_ko" = "requirements_body",
  "benefits_body_ko" = "benefits_body",
  "content_guide_body_ko" = "content_guide_body",
  "keywords_body_ko" = "keywords_body",
  "links_body_ko" = "links_body",
  "notice_body_ko" = "notice_body";

ALTER TABLE "campaigns"
  ALTER COLUMN "title_ko" SET NOT NULL,
  ALTER COLUMN "intro_ko" SET NOT NULL,
  ALTER COLUMN "business_name_ko" SET NOT NULL;

ALTER TABLE "campaigns"
  DROP COLUMN "title",
  DROP COLUMN "intro",
  DROP COLUMN "business_name",
  DROP COLUMN "requirements_body",
  DROP COLUMN "benefits_body",
  DROP COLUMN "content_guide_body",
  DROP COLUMN "keywords_body",
  DROP COLUMN "links_body",
  DROP COLUMN "notice_body";

ALTER TABLE "notices"
  ADD COLUMN "title_ko" TEXT,
  ADD COLUMN "title_en" TEXT,
  ADD COLUMN "title_vi" TEXT,
  ADD COLUMN "body_ko" JSONB,
  ADD COLUMN "body_en" JSONB,
  ADD COLUMN "body_vi" JSONB;

UPDATE "notices" SET "title_ko" = "title", "body_ko" = "body";

ALTER TABLE "notices"
  ALTER COLUMN "title_ko" SET NOT NULL,
  ALTER COLUMN "body_ko" SET NOT NULL;

ALTER TABLE "notices" DROP COLUMN "title", DROP COLUMN "body";

ALTER TABLE "faqs"
  ADD COLUMN "question_ko" TEXT,
  ADD COLUMN "question_en" TEXT,
  ADD COLUMN "question_vi" TEXT,
  ADD COLUMN "answer_ko" JSONB,
  ADD COLUMN "answer_en" JSONB,
  ADD COLUMN "answer_vi" JSONB;

UPDATE "faqs" SET "question_ko" = "question", "answer_ko" = "answer";

ALTER TABLE "faqs"
  ALTER COLUMN "question_ko" SET NOT NULL,
  ALTER COLUMN "answer_ko" SET NOT NULL;

ALTER TABLE "faqs" DROP COLUMN "question", DROP COLUMN "answer";

ALTER TABLE "home_carousels"
  ADD COLUMN "title_ko" TEXT,
  ADD COLUMN "title_en" TEXT,
  ADD COLUMN "title_vi" TEXT;

UPDATE "home_carousels" SET "title_ko" = "title";

ALTER TABLE "home_carousels" ALTER COLUMN "title_ko" SET NOT NULL;

ALTER TABLE "home_carousels" DROP COLUMN "title";
