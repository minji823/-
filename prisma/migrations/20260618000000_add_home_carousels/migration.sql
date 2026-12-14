CREATE TABLE "home_carousels" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "home_carousels_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "home_carousels_is_active_sort_order_idx" ON "home_carousels"("is_active", "sort_order");

CREATE TABLE "home_carousel_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "carousel_id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "home_carousel_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "home_carousel_items_carousel_id_sort_order_idx" ON "home_carousel_items"("carousel_id", "sort_order");

CREATE UNIQUE INDEX "home_carousel_items_carousel_id_campaign_id_key" ON "home_carousel_items"("carousel_id", "campaign_id");

ALTER TABLE "home_carousel_items" ADD CONSTRAINT "home_carousel_items_carousel_id_fkey" FOREIGN KEY ("carousel_id") REFERENCES "home_carousels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "home_carousel_items" ADD CONSTRAINT "home_carousel_items_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
