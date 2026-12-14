CREATE TABLE "phone_verifications" (
  "id"          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  "phone"       TEXT         NOT NULL,
  "code"        TEXT         NOT NULL,
  "expires_at"  TIMESTAMP(3) NOT NULL,
  "verified_at" TIMESTAMP(3),
  "attempts"    INTEGER      NOT NULL DEFAULT 0,
  "created_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "phone_verifications_phone_created_at_idx"
  ON "phone_verifications" ("phone", "created_at" DESC);
