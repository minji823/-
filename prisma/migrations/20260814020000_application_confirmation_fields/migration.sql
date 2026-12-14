ALTER TABLE "campaigns" ADD COLUMN "extra_confirmation_fields" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "applications" ADD COLUMN "confirmation_answers" JSONB NOT NULL DEFAULT '[]';
