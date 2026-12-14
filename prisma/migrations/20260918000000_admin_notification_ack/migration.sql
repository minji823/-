ALTER TABLE "application_changes" ADD COLUMN IF NOT EXISTS "acked_at" TIMESTAMP(3);
ALTER TABLE "application_changes" ADD COLUMN IF NOT EXISTS "acked_by_id" UUID;

ALTER TABLE "inquiries" ADD COLUMN IF NOT EXISTS "acked_at" TIMESTAMP(3);
ALTER TABLE "inquiries" ADD COLUMN IF NOT EXISTS "acked_by_id" UUID;

ALTER TABLE "return_contents" ADD COLUMN IF NOT EXISTS "acked_at" TIMESTAMP(3);
ALTER TABLE "return_contents" ADD COLUMN IF NOT EXISTS "acked_by_id" UUID;

UPDATE "application_changes"
   SET "acked_at" = NOW()
 WHERE "type" = 'participation_cancel'
   AND "acked_at" IS NULL;

CREATE INDEX IF NOT EXISTS "application_changes_type_acked_at_created_at_idx"
    ON "application_changes" ("type", "acked_at", "created_at");

CREATE INDEX IF NOT EXISTS "applications_status_visit_date_idx"
    ON "applications" ("status", "visit_date");
