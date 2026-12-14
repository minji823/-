ALTER TYPE "InquiryCategory" RENAME VALUE 'campaign_progress' TO 'experience_use';

ALTER TYPE "InquiryCategory" ADD VALUE 'booking_change';
ALTER TYPE "InquiryCategory" ADD VALUE 'payment';

ALTER TABLE "inquiries" ADD COLUMN "attachments" JSONB;
