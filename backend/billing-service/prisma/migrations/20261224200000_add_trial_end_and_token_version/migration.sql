-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN "trialEnd" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
