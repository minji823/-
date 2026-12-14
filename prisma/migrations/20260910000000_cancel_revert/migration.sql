ALTER TYPE "ApplicationChangeType" ADD VALUE IF NOT EXISTS 'admin_cancel';

ALTER TYPE "ApplicationChangeType" ADD VALUE IF NOT EXISTS 'cancel_revert';

ALTER TABLE "application_changes" ADD COLUMN "manner_delta" INTEGER;
