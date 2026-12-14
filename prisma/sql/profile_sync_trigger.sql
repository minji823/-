-- Profile sync trigger: auth.users INSERT -> public.profiles INSERT
--
-- This SQL references the Supabase-managed auth schema, which doesn't exist
-- in Prisma's shadow database. So it lives outside prisma/migrations/ and is
-- applied via `pnpm db:bootstrap` against the actual Supabase DB.
-- Idempotent — safe to re-run after schema changes.
--
-- Only `name` is read from raw_user_meta_data (set by signupAction, or
-- supplied by the OAuth provider — Kakao puts it in `name` / `full_name`).
--
-- role / onboarded / phone are NEVER taken from metadata. raw_user_meta_data
-- is whatever the caller of GoTrue's public /signup endpoint puts in
-- `options.data`, and the publishable key that endpoint needs ships to every
-- browser — trusting `role` there let anyone sign up as admin, and trusting
-- `phone` let them claim a number without OTP. Every row therefore starts as
-- an un-onboarded influencer with no phone, and the server code that has
-- actually checked the values promotes it afterwards through Prisma:
--   - signupAction: phone (OTP-verified) + onboarded
--   - createBrandAccountAction: role='brand' + onboarded + phone
--   - create_admin.ts / test_accounts.ts / e2e: role + onboarded (upsert)
--   - /auth/callback: phone from the Kakao API; /onboarding: onboarded
--
-- Email fallback:
--   profiles.email has a CHECK (email <> '') and a UNIQUE index, so we can't
--   just COALESCE to ''. When the auth user has no email (OAuth provider
--   didn't return one), we synthesize one under @no-email.campaignhub.local
--   using the user's UUID. Application code can detect this domain to mean
--   "this user hasn't given us a real email yet" and prompt for one.

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public, pg_temp
LANGUAGE plpgsql
AS $$
DECLARE
  resolved_email TEXT;
BEGIN
  resolved_email := NULLIF(NEW.email, '');
  IF resolved_email IS NULL THEN
    resolved_email := 'oauth-' || NEW.id || '@no-email.campaignhub.local';
  END IF;

  INSERT INTO public.profiles (id, email, name, phone, role, onboarded, created_at, updated_at)
  VALUES (
    NEW.id,
    resolved_email,
    COALESCE(
      NEW.raw_user_meta_data->>'name',
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'preferred_username',
      split_part(resolved_email, '@', 1)
    ),
    -- Fixed values — see the header: metadata is caller-controlled.
    NULL,
    'influencer'::"Role",
    false,
    NOW(),
    NOW()
  )
  -- Idempotent — never error if a profile row for this id already exists
  -- (e.g. re-run, or app-side self-heal raced ahead). Existing row wins.
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Keep profiles.email in sync when a user changes their email via Supabase
-- (email_change flow). Without this the profiles row keeps the old address and
-- drifts from auth.users — breaking email-based lookups (duplicate check,
-- contact). Only syncs a non-empty new email; profiles.email is UNIQUE so a
-- collision aborts the change (intended).
CREATE OR REPLACE FUNCTION public.handle_auth_user_email_change()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public, pg_temp
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email AND NULLIF(NEW.email, '') IS NOT NULL THEN
    UPDATE public.profiles
       SET email = NEW.email, updated_at = NOW()
     WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_change ON auth.users;
CREATE TRIGGER on_auth_user_email_change
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_email_change();
