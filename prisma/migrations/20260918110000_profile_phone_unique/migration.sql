UPDATE "profiles"
   SET "phone" = regexp_replace("phone", '\D', '', 'g')
 WHERE "phone" IS NOT NULL AND "phone" <> regexp_replace("phone", '\D', '', 'g');

UPDATE "profiles"
   SET "deleted_phone" = regexp_replace("deleted_phone", '\D', '', 'g')
 WHERE "deleted_phone" IS NOT NULL
   AND "deleted_phone" <> regexp_replace("deleted_phone", '\D', '', 'g');

UPDATE "profiles" SET "phone" = NULL WHERE "phone" = '';

CREATE UNIQUE INDEX IF NOT EXISTS "profiles_phone_key" ON "profiles"("phone");
