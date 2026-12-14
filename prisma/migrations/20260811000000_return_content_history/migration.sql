CREATE TABLE "return_content_history" (
  "id"              UUID         NOT NULL DEFAULT gen_random_uuid(),
  "application_id"  UUID         NOT NULL,
  "attempt"         INTEGER      NOT NULL,
  "url"             TEXT         NOT NULL,
  "documents"       JSONB        NOT NULL DEFAULT '[]',
  "banner_inserted" BOOLEAN      NOT NULL DEFAULT false,
  "submitted_at"    TIMESTAMP(3) NOT NULL,
  "review_status"   "ReturnContentStatus" NOT NULL,
  "review_note"     TEXT,
  "reviewed_at"     TIMESTAMP(3),
  "archived_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "return_content_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "return_content_history_application_id_attempt_idx"
  ON "return_content_history" ("application_id", "attempt");

ALTER TABLE "return_content_history"
  ADD CONSTRAINT "return_content_history_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
