ALTER TABLE "campaigns" ADD COLUMN "paid_article_fee" INTEGER;

ALTER TABLE "campaigns"
  ADD COLUMN "content_guide_summary_ko" TEXT,
  ADD COLUMN "content_guide_summary_en" TEXT,
  ADD COLUMN "content_guide_summary_vi" TEXT;
