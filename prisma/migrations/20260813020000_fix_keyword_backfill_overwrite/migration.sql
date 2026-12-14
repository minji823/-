-- Drop the list labels '키워드' / '해시태그' that an earlier backfill stored as keywords.
UPDATE "campaigns"
SET "required_keywords" = ARRAY(
      SELECT k FROM unnest("required_keywords") k WHERE k NOT IN ('키워드', '해시태그')
    )
WHERE "required_keywords" && ARRAY['키워드', '해시태그']::TEXT[];
