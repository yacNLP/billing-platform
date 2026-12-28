-- One-off invoices: they have no subscription. Nothing existing changes.
-- AlterTable
ALTER TABLE "Invoice" ALTER COLUMN "subscriptionId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "InvoiceDraft" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "lines" JSONB NOT NULL,
    "serviceStart" DATE NOT NULL,
    "serviceEnd" DATE NOT NULL,
    "issuedOn" DATE,
    "dueOn" DATE NOT NULL,
    "terms" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "InvoiceDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoiceDraft_tenantId_id_idx" ON "InvoiceDraft"("tenantId", "id");

-- CreateIndex
CREATE INDEX "InvoiceDraft_customerId_idx" ON "InvoiceDraft"("customerId");

-- AddForeignKey
ALTER TABLE "InvoiceDraft" ADD CONSTRAINT "InvoiceDraft_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceDraft" ADD CONSTRAINT "InvoiceDraft_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Only the change of a subscription can be behind an invoice of a subscription.
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_change_has_subscription_check"
  CHECK ("subscriptionChangeId" IS NULL OR "subscriptionId" IS NOT NULL);
