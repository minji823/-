CREATE TABLE "application_notices" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "alimtalk_sent_at" TIMESTAMP(3),
    "actor_id" UUID,
    "actor_name" TEXT,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_notices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "application_notices_application_id_created_at_idx" ON "application_notices"("application_id", "created_at" DESC);

ALTER TABLE "application_notices" ADD CONSTRAINT "application_notices_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
