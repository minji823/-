ALTER TABLE "campaigns"
  ADD COLUMN "extra_info_body_ko" JSONB,
  ADD COLUMN "extra_info_body_en" JSONB,
  ADD COLUMN "extra_info_body_vi" JSONB,
  ADD COLUMN "map_query" TEXT;
