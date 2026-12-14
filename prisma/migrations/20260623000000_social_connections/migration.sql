CREATE TABLE "social_connections" (
    "id" UUID NOT NULL,
    "influencer_id" UUID NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "external_account_id" TEXT NOT NULL,
    "handle" TEXT,
    "profile_url" TEXT,
    "access_token_enc" TEXT,
    "refresh_token_enc" TEXT,
    "token_expires_at" TIMESTAMP(3),
    "stats" JSONB,
    "stats_fetched_at" TIMESTAMP(3),
    "verified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "social_connections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "social_connections_influencer_id_platform_key" ON "social_connections"("influencer_id", "platform");
CREATE INDEX "social_connections_influencer_id_idx" ON "social_connections"("influencer_id");

ALTER TABLE "social_connections" ADD CONSTRAINT "social_connections_influencer_id_fkey" FOREIGN KEY ("influencer_id") REFERENCES "influencers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
