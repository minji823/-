ALTER TABLE "campaigns"
  ADD COLUMN "base_headcount" INTEGER,
  ADD COLUMN "store_url"      TEXT;

UPDATE "campaigns"
   SET "base_headcount" = 2,
       "store_url"      = 'https://store.example.com/'
 WHERE "campaign_type" <> 'paid_article';
