CREATE TYPE "InquiryCategory" AS ENUM (
  'campaign_apply',
  'campaign_progress',
  'return_content',
  'account',
  'etc'
);

CREATE TABLE "inquiries" (
  "id"             UUID NOT NULL DEFAULT gen_random_uuid(),
  "author_id"      UUID NOT NULL,
  "category"       "InquiryCategory" NOT NULL,
  "title"          TEXT NOT NULL,
  "body"           TEXT NOT NULL,
  "reply_body"     TEXT,
  "replied_at"     TIMESTAMP(3),
  "replied_by_id"  UUID,
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"     TIMESTAMP(3) NOT NULL,

  CONSTRAINT "inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inquiries_author_id_fkey" FOREIGN KEY ("author_id")
    REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "inquiries_author_id_idx" ON "inquiries"("author_id");
CREATE INDEX "inquiries_created_at_idx" ON "inquiries"("created_at");

CREATE TABLE "notices" (
  "id"           UUID NOT NULL DEFAULT gen_random_uuid(),
  "title"        TEXT NOT NULL,
  "body"         JSONB NOT NULL,
  "pinned"       BOOLEAN NOT NULL DEFAULT false,
  "is_published" BOOLEAN NOT NULL DEFAULT true,
  "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"   TIMESTAMP(3) NOT NULL,

  CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "notices_is_published_pinned_created_at_idx"
  ON "notices"("is_published", "pinned", "created_at");

CREATE TABLE "faqs" (
  "id"           UUID NOT NULL DEFAULT gen_random_uuid(),
  "question"     TEXT NOT NULL,
  "answer"       JSONB NOT NULL,
  "sort_order"   INTEGER NOT NULL DEFAULT 0,
  "is_published" BOOLEAN NOT NULL DEFAULT true,
  "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"   TIMESTAMP(3) NOT NULL,

  CONSTRAINT "faqs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "faqs_is_published_sort_order_idx"
  ON "faqs"("is_published", "sort_order");
