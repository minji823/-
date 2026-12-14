CREATE TYPE "InquiryResolution" AS ENUM ('duplicate', 'answered_elsewhere', 'other');

ALTER TABLE "inquiries" ADD COLUMN "resolution" "InquiryResolution";
ALTER TABLE "inquiries" ADD COLUMN "resolution_note" TEXT;
ALTER TABLE "inquiries" ADD COLUMN "deleted_at" TIMESTAMP(3);
ALTER TABLE "inquiries" ADD COLUMN "deleted_by_id" UUID;

CREATE INDEX "inquiries_deleted_at_replied_at_created_at_idx" ON "inquiries"("deleted_at", "replied_at", "created_at");

