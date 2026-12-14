ALTER TABLE "campaigns" ADD COLUMN "detail_image_urls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "campaigns"
SET "detail_image_urls" = ARRAY["detail_image_url"]
WHERE "detail_image_url" IS NOT NULL AND "detail_image_url" <> '';

ALTER TABLE "campaigns" DROP COLUMN "detail_image_url";
