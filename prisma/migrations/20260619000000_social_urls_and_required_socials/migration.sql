ALTER TABLE "influencers" ADD COLUMN "youtube_url" TEXT;
ALTER TABLE "influencers" ALTER COLUMN "blog_url" DROP NOT NULL;

CREATE TYPE "SocialPlatform" AS ENUM ('blog', 'instagram', 'youtube');
ALTER TABLE "campaigns"
  ADD COLUMN "required_socials" "SocialPlatform"[] NOT NULL DEFAULT ARRAY['blog']::"SocialPlatform"[];
