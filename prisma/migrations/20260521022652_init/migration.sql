CREATE TYPE "Role" AS ENUM ('influencer', 'admin', 'brand');

CREATE TYPE "CampaignCategory" AS ENUM ('tour_ticket', 'food_massage', 'hotel', 'paid_article', 'one_time_event');

CREATE TYPE "CampaignStatus" AS ENUM ('draft', 'pending_review', 'active', 'closed', 'rejected');

CREATE TYPE "ApplicationStatus" AS ENUM ('pending', 'selected', 'rejected', 'in_progress', 'awaiting_return', 'under_review', 'completed', 'cancelled', 'no_show');

CREATE TYPE "ReturnContentStatus" AS ENUM ('submitted', 'approved', 'rejected');

CREATE TABLE "profiles" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "role" "Role" NOT NULL DEFAULT 'influencer',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "influencers" (
    "id" UUID NOT NULL,
    "blog_url" TEXT NOT NULL,
    "instagram_url" TEXT,
    "blog_visitors" INTEGER,
    "blog_index" INTEGER,
    "instagram_followers" INTEGER,
    "avg_views" INTEGER,
    "manner_score" INTEGER NOT NULL DEFAULT 80,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "influencers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "brands" (
    "id" UUID NOT NULL,
    "business_name" TEXT NOT NULL,
    "business_registration_no" TEXT,
    "logo_url" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "campaigns" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "category" "CampaignCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "requirements" TEXT[],
    "deadline" DATE NOT NULL,
    "total_spots" INTEGER NOT NULL,
    "spots_available" INTEGER NOT NULL,
    "status" "CampaignStatus" NOT NULL DEFAULT 'draft',
    "image_url" TEXT,
    "brand_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "applications" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "influencer_id" UUID NOT NULL,
    "visit_date" DATE NOT NULL,
    "num_people" INTEGER NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'pending',
    "applied_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "return_contents" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "status" "ReturnContentStatus" NOT NULL DEFAULT 'submitted',
    "review_note" TEXT,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),

    CONSTRAINT "return_contents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "profiles_email_key" ON "profiles"("email");

CREATE INDEX "campaigns_brand_id_idx" ON "campaigns"("brand_id");

CREATE INDEX "campaigns_status_idx" ON "campaigns"("status");

CREATE UNIQUE INDEX "applications_campaign_id_influencer_id_key" ON "applications"("campaign_id", "influencer_id");

CREATE UNIQUE INDEX "return_contents_application_id_key" ON "return_contents"("application_id");

ALTER TABLE "influencers" ADD CONSTRAINT "influencers_id_fkey" FOREIGN KEY ("id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "brands" ADD CONSTRAINT "brands_id_fkey" FOREIGN KEY ("id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "applications" ADD CONSTRAINT "applications_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "applications" ADD CONSTRAINT "applications_influencer_id_fkey" FOREIGN KEY ("influencer_id") REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "return_contents" ADD CONSTRAINT "return_contents_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
