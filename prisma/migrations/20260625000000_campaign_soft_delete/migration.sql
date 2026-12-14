ALTER TABLE "campaigns" ADD COLUMN "deleted_at" TIMESTAMP(3);

CREATE INDEX "campaigns_deleted_at_idx" ON "campaigns"("deleted_at");
