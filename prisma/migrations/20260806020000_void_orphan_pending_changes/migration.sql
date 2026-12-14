UPDATE "application_changes" c
SET "status" = 'voided'
FROM "applications" a
WHERE c."application_id" = a."id"
  AND c."type" = 'schedule_change_request'
  AND c."status" = 'pending'
  AND a."status" NOT IN ('pending', 'selected', 'confirmed');
