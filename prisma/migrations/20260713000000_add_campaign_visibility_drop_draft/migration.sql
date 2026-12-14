DROP POLICY IF EXISTS "campaigns_public_read_active" ON public.campaigns;

BEGIN;
CREATE TYPE "CampaignStatus_new" AS ENUM ('pending_review', 'active', 'closed', 'rejected');
ALTER TABLE "campaigns" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "campaigns" ALTER COLUMN "status" TYPE "CampaignStatus_new" USING ("status"::text::"CampaignStatus_new");
ALTER TYPE "CampaignStatus" RENAME TO "CampaignStatus_old";
ALTER TYPE "CampaignStatus_new" RENAME TO "CampaignStatus";
DROP TYPE "CampaignStatus_old";
ALTER TABLE "campaigns" ALTER COLUMN "status" SET DEFAULT 'pending_review';
COMMIT;

ALTER TABLE "campaigns" ADD COLUMN     "is_visible" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "status" SET DEFAULT 'pending_review';

CREATE POLICY "campaigns_public_read_active" ON public.campaigns
  FOR SELECT TO anon, authenticated
  USING (status IN ('active', 'closed') AND is_visible AND deleted_at IS NULL);
