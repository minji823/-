UPDATE applications a
SET    status = 'awaiting_return',
       content_due_at = COALESCE(
         a.content_due_at,
         a.visit_date + INTERVAL '9 days' + INTERVAL '14 hours 59 minutes 59.999 seconds'
       )
FROM   campaigns c
WHERE  c.id = a.campaign_id
  AND  c.campaign_type = 'paid_article'
  AND  a.status = 'in_progress';
