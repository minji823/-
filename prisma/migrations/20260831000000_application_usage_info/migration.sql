ALTER TABLE "applications" ADD COLUMN "usage_files" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "applications" ADD COLUMN "usage_note" TEXT;
ALTER TABLE "applications" ADD COLUMN "usage_info_updated_at" TIMESTAMP(3);
ALTER TABLE "applications" ADD COLUMN "usage_info_notified_at" TIMESTAMP(3);
