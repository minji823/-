ALTER TABLE "applications"
  ADD COLUMN "applicant_time" TEXT,
  ADD COLUMN "num_adults" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "num_children" INTEGER NOT NULL DEFAULT 0;

UPDATE "applications" SET "num_adults" = "num_people";

ALTER TABLE "applications" DROP COLUMN "num_people";
