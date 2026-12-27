-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "quantity" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "subscriptionChangeId" INTEGER;

-- AlterTable
ALTER TABLE "InvoiceLine" ADD COLUMN     "discountAmount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "CreditNote" ADD COLUMN     "subscriptionChangeId" INTEGER;

-- CreateTable
CREATE TABLE "SubscriptionChange" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "subscriptionId" INTEGER NOT NULL,
    "fromPlanId" INTEGER NOT NULL,
    "fromQuantity" INTEGER NOT NULL,
    "fromAmount" INTEGER NOT NULL,
    "fromInterval" "BillingInterval" NOT NULL,
    "fromIntervalCount" INTEGER NOT NULL,
    "planId" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "interval" "BillingInterval" NOT NULL,
    "intervalCount" INTEGER NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "effectiveAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),
    "createdByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionDiscount" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "subscriptionId" INTEGER NOT NULL,
    "rate" INTEGER,
    "amount" INTEGER,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "createdByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionDiscount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SubscriptionChange_tenantId_idx" ON "SubscriptionChange"("tenantId");

-- CreateIndex
CREATE INDEX "SubscriptionChange_subscriptionId_idx" ON "SubscriptionChange"("subscriptionId");

-- CreateIndex
CREATE INDEX "SubscriptionDiscount_tenantId_idx" ON "SubscriptionDiscount"("tenantId");

-- CreateIndex
CREATE INDEX "SubscriptionDiscount_subscriptionId_idx" ON "SubscriptionDiscount"("subscriptionId");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_subscriptionChangeId_fkey" FOREIGN KEY ("subscriptionChangeId") REFERENCES "SubscriptionChange"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_fromPlanId_fkey" FOREIGN KEY ("fromPlanId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionDiscount" ADD CONSTRAINT "SubscriptionDiscount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionDiscount" ADD CONSTRAINT "SubscriptionDiscount_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionDiscount" ADD CONSTRAINT "SubscriptionDiscount_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_subscriptionChangeId_fkey" FOREIGN KEY ("subscriptionChangeId") REFERENCES "SubscriptionChange"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One change at most waits for the next period of a subscription.
CREATE UNIQUE INDEX "SubscriptionChange_one_waiting_key"
ON "SubscriptionChange"("subscriptionId")
WHERE "appliedAt" IS NULL AND "canceledAt" IS NULL;

ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_quantity_check"
  CHECK ("quantity" > 0);

ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_terms_check"
  CHECK ("quantity" > 0 AND "amount" > 0 AND ("appliedAt" IS NULL OR "canceledAt" IS NULL));

ALTER TABLE "SubscriptionDiscount" ADD CONSTRAINT "SubscriptionDiscount_value_check"
  CHECK (
    num_nonnulls("rate", "amount") = 1
    AND ("rate" IS NULL OR ("rate" > 0 AND "rate" < 10000))
    AND ("amount" IS NULL OR "amount" > 0)
    AND ("endsAt" IS NULL OR "endsAt" >= "startsAt")
  );

ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_discount_check"
  CHECK ("discountAmount" >= 0);

-- The invoice of a change completes the one of the period, for the same days when
-- the change is made on the first one.
DROP INDEX "Invoice_one_per_period_key";
CREATE UNIQUE INDEX "Invoice_one_per_period_key"
ON "Invoice" ("tenantId", "subscriptionId", "periodStart", "periodEnd")
WHERE "status" <> 'VOID' AND "amountCredited" < "amountDue" AND "subscriptionChangeId" IS NULL;
