CREATE TYPE "ConfirmationReviewStatus" AS ENUM ('submitted', 'approved', 'rejected');

ALTER TABLE "applications" ADD COLUMN "confirmation_review_status" "ConfirmationReviewStatus";
ALTER TABLE "applications" ADD COLUMN "confirmation_review_note" TEXT;
ALTER TABLE "applications" ADD COLUMN "confirmation_reviewed_at" TIMESTAMP(3);
