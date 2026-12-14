CREATE TYPE "MemberAuditAction" AS ENUM ('manner_score_adjust', 'memo_update', 'blacklist_add', 'blacklist_remove');

CREATE TABLE "member_audit_logs" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "actor_name" TEXT NOT NULL,
    "action" "MemberAuditAction" NOT NULL,
    "detail" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "member_audit_logs_profile_id_created_at_idx" ON "member_audit_logs"("profile_id", "created_at" DESC);
