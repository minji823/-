DROP INDEX "reservation_lark_records_pending_kind_idx";

ALTER TABLE "reservation_lark_records" DROP COLUMN "attempted_at",
DROP COLUMN "error",
DROP COLUMN "manager_open_id",
DROP COLUMN "pending_kind",
DROP COLUMN "synced_at",
ADD COLUMN     "attachment_tokens" JSONB NOT NULL DEFAULT '{}';
