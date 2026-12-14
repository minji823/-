CREATE INDEX "applications_applied_at_idx" ON "applications"("applied_at" DESC);

CREATE INDEX "applications_status_applied_at_idx" ON "applications"("status", "applied_at" DESC);

CREATE INDEX "applications_campaign_id_applied_at_idx" ON "applications"("campaign_id", "applied_at" DESC);

CREATE INDEX "applications_visit_date_idx" ON "applications"("visit_date");

CREATE INDEX "applications_influencer_id_idx" ON "applications"("influencer_id");

CREATE INDEX "campaigns_deleted_at_created_at_idx" ON "campaigns"("deleted_at", "created_at" DESC);

CREATE INDEX "campaigns_deleted_at_application_end_at_idx" ON "campaigns"("deleted_at", "application_end_at");

