UPDATE "application_changes"
   SET "acked_at" = NOW()
 WHERE "type" = 'schedule_change_request'
   AND "status" <> 'pending'
   AND "acked_at" IS NULL;

UPDATE "return_contents" rc
   SET "acked_at" = NOW()
  FROM "applications" a
 WHERE a."id" = rc."application_id"
   AND a."status" <> 'under_review'
   AND rc."acked_at" IS NULL;

UPDATE "inquiries"
   SET "acked_at" = NOW()
 WHERE ("replied_at" IS NOT NULL OR "deleted_at" IS NOT NULL)
   AND "acked_at" IS NULL;

