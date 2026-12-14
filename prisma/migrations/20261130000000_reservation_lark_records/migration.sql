CREATE TABLE "reservation_lark_records" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "record_id" TEXT,
    "record_url" TEXT,
    "pending_kind" "ReservationMessageKind",
    "manager_open_id" TEXT,
    "error" TEXT,
    "attempted_at" TIMESTAMP(3),
    "synced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservation_lark_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "reservation_lark_records_application_id_key" ON "reservation_lark_records"("application_id");

CREATE INDEX "reservation_lark_records_pending_kind_idx" ON "reservation_lark_records"("pending_kind");

ALTER TABLE "reservation_lark_records" ADD CONSTRAINT "reservation_lark_records_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
