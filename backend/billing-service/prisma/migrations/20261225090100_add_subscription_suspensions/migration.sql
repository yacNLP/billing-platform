-- CreateEnum
CREATE TYPE "SuspensionEndReason" AS ENUM ('RESUMED', 'CANCELED', 'EXPIRED', 'REPLACED');

-- CreateEnum
CREATE TYPE "RegularizationResolution" AS ENUM ('KEPT_DUE', 'VOIDED', 'HANDLED_EXTERNALLY');

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "billingAnchor" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SubscriptionSuspension" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "subscriptionId" INTEGER NOT NULL,
    "suspendedAt" TIMESTAMP(3) NOT NULL,
    "suspendNote" TEXT,
    "startedByUserId" INTEGER,
    "endedAt" TIMESTAMP(3),
    "endReason" "SuspensionEndReason",
    "endNote" TEXT,
    "endedByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionSuspension_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceRegularization" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "suspensionId" INTEGER NOT NULL,
    "invoiceId" INTEGER NOT NULL,
    "resolution" "RegularizationResolution",
    "note" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceRegularization_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SubscriptionSuspension_tenantId_idx" ON "SubscriptionSuspension"("tenantId");

-- CreateIndex
CREATE INDEX "SubscriptionSuspension_subscriptionId_idx" ON "SubscriptionSuspension"("subscriptionId");

-- CreateIndex
CREATE INDEX "InvoiceRegularization_tenantId_resolvedAt_idx" ON "InvoiceRegularization"("tenantId", "resolvedAt");

-- CreateIndex
CREATE INDEX "InvoiceRegularization_invoiceId_idx" ON "InvoiceRegularization"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceRegularization_suspensionId_invoiceId_key" ON "InvoiceRegularization"("suspensionId", "invoiceId");

-- AddForeignKey
ALTER TABLE "SubscriptionSuspension" ADD CONSTRAINT "SubscriptionSuspension_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionSuspension" ADD CONSTRAINT "SubscriptionSuspension_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionSuspension" ADD CONSTRAINT "SubscriptionSuspension_startedByUserId_fkey" FOREIGN KEY ("startedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionSuspension" ADD CONSTRAINT "SubscriptionSuspension_endedByUserId_fkey" FOREIGN KEY ("endedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceRegularization" ADD CONSTRAINT "InvoiceRegularization_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceRegularization" ADD CONSTRAINT "InvoiceRegularization_suspensionId_fkey" FOREIGN KEY ("suspensionId") REFERENCES "SubscriptionSuspension"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceRegularization" ADD CONSTRAINT "InvoiceRegularization_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceRegularization" ADD CONSTRAINT "InvoiceRegularization_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A subscription has at most one suspension in progress.
CREATE UNIQUE INDEX "SubscriptionSuspension_one_open_per_subscription_key"
ON "SubscriptionSuspension"("subscriptionId")
WHERE "endedAt" IS NULL;

ALTER TABLE "SubscriptionSuspension"
ADD CONSTRAINT "SubscriptionSuspension_dates_check"
CHECK ("endedAt" IS NULL OR "endedAt" >= "suspendedAt");
