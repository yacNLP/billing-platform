-- CreateEnum
CREATE TYPE "WorkspacePlanStatus" AS ENUM ('PILOT', 'TRIALING', 'ACTIVE', 'PAST_DUE', 'ENDED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isOwner" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isStaff" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "UserSession" ADD COLUMN     "supportGrantId" INTEGER;

-- CreateTable
CREATE TABLE "Offer" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500) NOT NULL DEFAULT '',
    "descriptionEn" VARCHAR(500) NOT NULL DEFAULT '',
    "amount" INTEGER,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'EUR',
    "interval" "BillingInterval" NOT NULL DEFAULT 'MONTH',
    "stripePriceId" TEXT,
    "trialDays" INTEGER NOT NULL DEFAULT 14,
    "maxCustomers" INTEGER,
    "maxMembers" INTEGER,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspacePlan" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "offerId" INTEGER,
    "status" "WorkspacePlanStatus" NOT NULL DEFAULT 'PILOT',
    "trialEndsAt" TIMESTAMP(3),
    "trialNoticeAt" TIMESTAMP(3),
    "pastDueSince" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "stripeCustomerId" TEXT,
    "stripeSubscriptionId" TEXT,
    "checkoutSessionId" TEXT,
    "currentPeriodEnd" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspacePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportGrant" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "grantedByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "SupportGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformAction" (
    "id" SERIAL NOT NULL,
    "staffUserId" INTEGER,
    "tenantId" INTEGER,
    "action" VARCHAR(60) NOT NULL,
    "reason" VARCHAR(500),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Offer_code_key" ON "Offer"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Offer_stripePriceId_key" ON "Offer"("stripePriceId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspacePlan_tenantId_key" ON "WorkspacePlan"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspacePlan_stripeCustomerId_key" ON "WorkspacePlan"("stripeCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspacePlan_stripeSubscriptionId_key" ON "WorkspacePlan"("stripeSubscriptionId");

-- CreateIndex
CREATE INDEX "WorkspacePlan_status_idx" ON "WorkspacePlan"("status");

-- CreateIndex
CREATE INDEX "WorkspacePlan_offerId_idx" ON "WorkspacePlan"("offerId");

-- CreateIndex
CREATE INDEX "SupportGrant_tenantId_expiresAt_idx" ON "SupportGrant"("tenantId", "expiresAt");

-- CreateIndex
CREATE INDEX "PlatformAction_createdAt_idx" ON "PlatformAction"("createdAt");

-- CreateIndex
CREATE INDEX "PlatformAction_tenantId_idx" ON "PlatformAction"("tenantId");

-- AddForeignKey
ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_supportGrantId_fkey" FOREIGN KEY ("supportGrantId") REFERENCES "SupportGrant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspacePlan" ADD CONSTRAINT "WorkspacePlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspacePlan" ADD CONSTRAINT "WorkspacePlan_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportGrant" ADD CONSTRAINT "SupportGrant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportGrant" ADD CONSTRAINT "SupportGrant_grantedByUserId_fkey" FOREIGN KEY ("grantedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAction" ADD CONSTRAINT "PlatformAction_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformAction" ADD CONSTRAINT "PlatformAction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- One owner for a workspace: its first admin.
UPDATE "User" SET "isOwner" = true WHERE "id" IN (
  SELECT DISTINCT ON ("tenantId") "id" FROM "User"
  WHERE "role" = 'ADMIN' ORDER BY "tenantId", "createdAt", "id"
);
CREATE UNIQUE INDEX "User_one_owner_per_tenant_key" ON "User" ("tenantId") WHERE "isOwner";
