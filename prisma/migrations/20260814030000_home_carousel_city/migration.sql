ALTER TABLE "home_carousels" ADD COLUMN "city" "City";

DROP INDEX IF EXISTS "home_carousels_is_active_sort_order_idx";
CREATE INDEX "home_carousels_city_is_active_sort_order_idx"
  ON "home_carousels" ("city", "is_active", "sort_order");
