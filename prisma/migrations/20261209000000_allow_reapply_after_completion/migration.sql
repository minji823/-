DROP INDEX "applications_campaign_id_influencer_id_key";

CREATE INDEX "applications_campaign_id_influencer_id_applied_at_idx" ON "applications"("campaign_id", "influencer_id", "applied_at" DESC);

CREATE UNIQUE INDEX "applications_one_open_per_campaign_influencer"
  ON "applications"("campaign_id", "influencer_id")
  WHERE "status" NOT IN ('completed', 'paid', 'rejected', 'cancelled', 'no_show');
