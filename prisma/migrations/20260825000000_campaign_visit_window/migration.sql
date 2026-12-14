ALTER TABLE "campaigns"
  ADD COLUMN "visit_period_start_at" DATE,
  ADD COLUMN "visit_period_end_at" DATE,
  ADD COLUMN "visit_blocked_dates" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
