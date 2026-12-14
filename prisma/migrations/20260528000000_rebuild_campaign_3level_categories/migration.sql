TRUNCATE TABLE "campaigns" CASCADE;

ALTER TABLE "campaigns" DROP COLUMN "category";
DROP TYPE "CampaignCategory";

CREATE TYPE "CampaignType" AS ENUM ('sponsorship', 'paid_article', 'event');
CREATE TYPE "City" AS ENUM ('phu_quoc', 'nha_trang', 'da_nang');
CREATE TYPE "Theme" AS ENUM ('accommodation', 'tour_ticket', 'vehicle', 'food_massage');

ALTER TABLE "campaigns" ADD COLUMN "campaign_type" "CampaignType" NOT NULL;
ALTER TABLE "campaigns" ADD COLUMN "city" "City" NOT NULL;
ALTER TABLE "campaigns" ADD COLUMN "theme" "Theme" NOT NULL;

CREATE INDEX "campaigns_campaign_type_idx" ON "campaigns"("campaign_type");
CREATE INDEX "campaigns_city_idx" ON "campaigns"("city");
CREATE INDEX "campaigns_theme_idx" ON "campaigns"("theme");
