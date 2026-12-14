ALTER TABLE "profiles" ADD COLUMN     "admin_memo" TEXT,
ADD COLUMN     "blacklist_reason" TEXT,
ADD COLUMN     "blacklisted_at" TIMESTAMP(3),
ADD COLUMN     "deleted_at" TIMESTAMP(3),
ADD COLUMN     "deleted_email" TEXT,
ADD COLUMN     "deleted_phone" TEXT;
