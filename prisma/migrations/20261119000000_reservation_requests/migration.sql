CREATE TYPE "ReservationMessageKind" AS ENUM ('request', 'change', 'cancel');

CREATE TYPE "ReservationMessageStatus" AS ENUM ('sent', 'failed', 'unassigned', 'held', 'voided');

CREATE TYPE "ReservationSheetCategory" AS ENUM ('tour', 'accommodation', 'ticket', 'vehicle', 'food', 'spa', 'etc');

CREATE TYPE "ReservationSheetRowStatus" AS ENUM ('pending_insert', 'synced', 'pending_delete', 'deleted');

ALTER TABLE "campaigns" ADD COLUMN     "reservation_manager_id" UUID,
ADD COLUMN     "reservation_opt_out" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reservation_sheet_category" "ReservationSheetCategory";

ALTER TABLE "applications" ADD COLUMN     "reservation_reviewed_at" TIMESTAMP(3);

CREATE TABLE "reservation_managers" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "area" TEXT,
    "lark_open_id" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservation_managers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "reservation_messages" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "kind" "ReservationMessageKind" NOT NULL,
    "status" "ReservationMessageStatus" NOT NULL,
    "manager_id" UUID,
    "manager_name" TEXT,
    "note" TEXT,
    "before" JSONB,
    "after" JSONB,
    "error" TEXT,
    "sent_at" TIMESTAMP(3),
    "attempted_at" TIMESTAMP(3) NOT NULL,
    "actor_id" UUID,
    "actor_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "reservation_sheet_rows" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "activity_name" TEXT,
    "category" "ReservationSheetCategory",
    "item_name" TEXT NOT NULL,
    "num_adults" INTEGER NOT NULL,
    "num_children" INTEGER NOT NULL,
    "num_infants" INTEGER NOT NULL DEFAULT 0,
    "status" "ReservationSheetRowStatus" NOT NULL,
    "error" TEXT,
    "attempted_at" TIMESTAMP(3),
    "synced_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservation_sheet_rows_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reservation_managers_lark_open_id_key" ON "reservation_managers"("lark_open_id");

CREATE INDEX "reservation_messages_application_id_created_at_idx" ON "reservation_messages"("application_id", "created_at" DESC);

CREATE UNIQUE INDEX "reservation_sheet_rows_application_id_key" ON "reservation_sheet_rows"("application_id");

CREATE INDEX "reservation_sheet_rows_status_idx" ON "reservation_sheet_rows"("status");

ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_reservation_manager_id_fkey" FOREIGN KEY ("reservation_manager_id") REFERENCES "reservation_managers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "reservation_messages" ADD CONSTRAINT "reservation_messages_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "reservation_messages" ADD CONSTRAINT "reservation_messages_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "reservation_managers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "reservation_sheet_rows" ADD CONSTRAINT "reservation_sheet_rows_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

