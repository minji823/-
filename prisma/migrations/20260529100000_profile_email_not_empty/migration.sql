ALTER TABLE "profiles"
  ADD CONSTRAINT "profiles_email_not_empty" CHECK (email <> '');
