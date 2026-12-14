ALTER TABLE "profiles" ADD COLUMN "contact_email" TEXT;

UPDATE "profiles" SET "contact_email" = "email"
 WHERE "email" NOT LIKE '%@no-email.campaignhub.local'
   AND "email" NOT LIKE 'withdrawn-%@deleted.campaignhub.local';
