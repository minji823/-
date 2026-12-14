ALTER TABLE "campaigns"
  ADD COLUMN "extra_application_fields" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "applications"
  ADD COLUMN "extra_answers" JSONB NOT NULL DEFAULT '[]';
