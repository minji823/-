CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.f_unaccent(text)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT extensions.unaccent('extensions.unaccent'::regdictionary, $1) $$;

CREATE INDEX IF NOT EXISTS campaigns_search_trgm_idx
  ON campaigns
  USING gin (
    public.f_unaccent(lower(
      coalesce(title_ko, '') || ' ' || coalesce(title_en, '') || ' ' || coalesce(title_vi, '') || ' ' ||
      coalesce(business_name_ko, '') || ' ' || coalesce(business_name_en, '') || ' ' || coalesce(business_name_vi, '') || ' ' ||
      coalesce(intro_ko, '') || ' ' || coalesce(intro_en, '') || ' ' || coalesce(intro_vi, '')
    )) extensions.gin_trgm_ops
  );
