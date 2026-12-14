CREATE TYPE "PaidArticleKind" AS ENUM ('simple', 'top_exposure');

ALTER TABLE "campaigns" ADD COLUMN "paid_article_kind" "PaidArticleKind";

ALTER TABLE "applications" ADD COLUMN "content_asset_urls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "return_contents" ADD COLUMN "documents" JSONB NOT NULL DEFAULT '[]';
