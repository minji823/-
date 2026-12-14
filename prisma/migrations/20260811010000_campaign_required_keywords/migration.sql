ALTER TABLE "campaigns" ADD COLUMN "required_keywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "campaigns" c
SET "required_keywords" = sub.keywords
FROM (
  SELECT c2.id,
         COALESCE(
           array_agg(ltrim(btrim(b.txt), '#') ORDER BY b.ord)
             FILTER (WHERE ltrim(btrim(b.txt), '#') <> ''),
           ARRAY[]::TEXT[]
         ) AS keywords
  FROM "campaigns" c2
  LEFT JOIN LATERAL (
    SELECT blk.ord,
           (SELECT string_agg(inl->>'text', '')
              FROM jsonb_array_elements(blk.block->'content') inl
             WHERE jsonb_typeof(blk.block->'content') = 'array') AS txt
    FROM jsonb_array_elements(
           CASE WHEN jsonb_typeof(c2."keywords_body_ko") = 'array'
                THEN c2."keywords_body_ko" ELSE '[]'::jsonb END
         ) WITH ORDINALITY AS blk(block, ord)
  ) b ON TRUE
  GROUP BY c2.id
) sub
WHERE c."id" = sub."id";

ALTER TABLE "campaigns"
  DROP COLUMN "keywords_body_ko",
  DROP COLUMN "keywords_body_en",
  DROP COLUMN "keywords_body_vi";
