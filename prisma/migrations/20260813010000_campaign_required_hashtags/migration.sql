-- Split the required keywords into two columns: keywords and hashtags.
ALTER TABLE "campaigns" ADD COLUMN "required_hashtags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
