ALTER TABLE "blog_ownerships" ADD COLUMN     "code_issued_at" TIMESTAMP(3),
ALTER COLUMN "code" DROP NOT NULL;
