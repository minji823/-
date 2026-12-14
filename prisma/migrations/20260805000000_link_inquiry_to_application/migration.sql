ALTER TABLE "inquiries" ADD COLUMN     "application_id" UUID;

CREATE INDEX "inquiries_application_id_idx" ON "inquiries"("application_id");

ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
