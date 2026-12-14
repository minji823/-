CREATE TABLE "blog_ownerships" (
    "id" UUID NOT NULL,
    "influencer_id" UUID NOT NULL,
    "blog_id" TEXT NOT NULL,
    "blog_url" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blog_ownerships_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "blog_ownerships_influencer_id_key" ON "blog_ownerships"("influencer_id");

CREATE INDEX "blog_ownerships_blog_id_idx" ON "blog_ownerships"("blog_id");

ALTER TABLE "blog_ownerships" ADD CONSTRAINT "blog_ownerships_influencer_id_fkey" FOREIGN KEY ("influencer_id") REFERENCES "influencers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
