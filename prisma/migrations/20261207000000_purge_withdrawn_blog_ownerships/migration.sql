DELETE FROM "blog_ownerships" b
USING "profiles" p
WHERE b."influencer_id" = p."id"
  AND p."deleted_at" IS NOT NULL;
