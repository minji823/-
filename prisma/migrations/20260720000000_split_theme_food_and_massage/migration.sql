ALTER TYPE "Theme" RENAME TO "Theme_old";

CREATE TYPE "Theme" AS ENUM ('accommodation', 'tour_ticket', 'vehicle', 'food', 'massage');

ALTER TABLE "campaigns"
  ALTER COLUMN "theme" TYPE "Theme"
  USING (
    CASE "theme"::text
      WHEN 'food_massage' THEN 'food'
      ELSE "theme"::text
    END::"Theme"
  );

DROP TYPE "Theme_old";
