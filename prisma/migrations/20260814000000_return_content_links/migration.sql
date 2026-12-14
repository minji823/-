ALTER TABLE "return_contents" ADD COLUMN "links" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "return_content_history" ADD COLUMN "links" JSONB NOT NULL DEFAULT '[]';

UPDATE "return_contents" rc
SET "links" = jsonb_build_array(
      jsonb_build_object(
        'url', rc."url",
        'bannerInserted', rc."banner_inserted",
        'captures', COALESCE((
          SELECT jsonb_agg(d - 'docType')
          FROM jsonb_array_elements(rc."documents") d
          WHERE d->>'docType' = 'top_exposure_capture'
        ), '[]'::jsonb)
      )
    ),
    "documents" = COALESCE((
      SELECT jsonb_agg(d)
      FROM jsonb_array_elements(rc."documents") d
      WHERE d->>'docType' IS DISTINCT FROM 'top_exposure_capture'
    ), '[]'::jsonb)
WHERE jsonb_typeof(rc."documents") = 'array';

UPDATE "return_content_history" h
SET "links" = jsonb_build_array(
      jsonb_build_object(
        'url', h."url",
        'bannerInserted', h."banner_inserted",
        'captures', COALESCE((
          SELECT jsonb_agg(d - 'docType')
          FROM jsonb_array_elements(h."documents") d
          WHERE d->>'docType' = 'top_exposure_capture'
        ), '[]'::jsonb)
      )
    ),
    "documents" = COALESCE((
      SELECT jsonb_agg(d)
      FROM jsonb_array_elements(h."documents") d
      WHERE d->>'docType' IS DISTINCT FROM 'top_exposure_capture'
    ), '[]'::jsonb)
WHERE jsonb_typeof(h."documents") = 'array';

ALTER TABLE "return_contents" DROP COLUMN "url", DROP COLUMN "banner_inserted";
ALTER TABLE "return_content_history" DROP COLUMN "url", DROP COLUMN "banner_inserted";
