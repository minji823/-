ALTER TABLE "phone_verifications" ADD COLUMN     "requester_ip_hash" TEXT,
ADD COLUMN     "verify_token_hash" TEXT;

CREATE INDEX "phone_verifications_requester_ip_hash_created_at_idx" ON "phone_verifications"("requester_ip_hash", "created_at");

CREATE INDEX "phone_verifications_created_at_idx" ON "phone_verifications"("created_at");
