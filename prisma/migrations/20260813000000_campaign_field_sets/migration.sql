ALTER TABLE "campaigns" ADD COLUMN "show_map" BOOLEAN NOT NULL DEFAULT false;

UPDATE "campaigns" SET "show_map" = true WHERE "map_query" IS NOT NULL;

ALTER TABLE "campaigns"
  ADD COLUMN "extra_schedules" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "extra_sections"  JSONB NOT NULL DEFAULT '[]';
