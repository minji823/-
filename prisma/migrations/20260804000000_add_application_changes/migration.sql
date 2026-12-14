CREATE TYPE "ApplicationChangeType" AS ENUM ('application_edit', 'application_cancel', 'reapply', 'schedule_change_request', 'participation_cancel', 'unavailable_notice', 'schedule_adjust');

CREATE TYPE "ApplicationChangeStatus" AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE "application_changes" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "type" "ApplicationChangeType" NOT NULL,
    "status" "ApplicationChangeStatus" NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "confirmed_visit_date" DATE,
    "confirmed_applicant_time" TEXT,
    "reason" TEXT,
    "reject_reason" TEXT,
    "admin_note" TEXT,
    "penalty_waived" BOOLEAN NOT NULL DEFAULT false,
    "reviewed_at" TIMESTAMP(3),
    "actor_id" UUID,
    "actor_name" TEXT,
    "acted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "application_changes_application_id_created_at_idx" ON "application_changes"("application_id", "created_at" DESC);

CREATE INDEX "application_changes_status_created_at_idx" ON "application_changes"("status", "created_at" DESC);

ALTER TABLE "application_changes" ADD CONSTRAINT "application_changes_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
