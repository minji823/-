ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'confirmation_review' BEFORE 'confirmed';

ALTER TYPE "ApplicationChangeType" ADD VALUE IF NOT EXISTS 'confirmation_review';
