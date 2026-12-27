-- CreateEnum
CREATE TYPE "EInvoiceFlowKind" AS ENUM ('DOCUMENT', 'PAYMENT');

-- CreateEnum
CREATE TYPE "EInvoiceFlowStatus" AS ENUM ('QUEUED', 'SENT', 'ACCEPTED', 'FAILED');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "electronicAddress" VARCHAR(125);

-- CreateTable
CREATE TABLE "EInvoicingAccount" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "clientId" VARCHAR(200) NOT NULL,
    "clientSecret" TEXT NOT NULL,
    "organizationId" VARCHAR(100),
    "electronicAddress" VARCHAR(125),
    "isAutomatic" BOOLEAN NOT NULL DEFAULT false,
    "sendsFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "syncedUntil" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EInvoicingAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EInvoice" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "invoiceId" INTEGER,
    "creditNoteId" INTEGER,
    "statusCode" INTEGER,
    "statusAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EInvoiceFlow" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "eInvoiceId" INTEGER NOT NULL,
    "kind" "EInvoiceFlowKind" NOT NULL,
    "status" "EInvoiceFlowStatus" NOT NULL DEFAULT 'QUEUED',
    "sourceKey" VARCHAR(60) NOT NULL,
    "content" BYTEA NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "trackingId" UUID NOT NULL,
    "flowId" VARCHAR(64),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EInvoiceFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EInvoiceEvent" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "eInvoiceId" INTEGER NOT NULL,
    "externalId" VARCHAR(64) NOT NULL,
    "code" INTEGER NOT NULL,
    "reasons" JSONB NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EInvoiceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EInvoicingAccount_tenantId_key" ON "EInvoicingAccount"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoice_invoiceId_key" ON "EInvoice"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoice_creditNoteId_key" ON "EInvoice"("creditNoteId");

-- CreateIndex
CREATE INDEX "EInvoice_tenantId_statusCode_idx" ON "EInvoice"("tenantId", "statusCode");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoiceFlow_trackingId_key" ON "EInvoiceFlow"("trackingId");

-- CreateIndex
CREATE INDEX "EInvoiceFlow_tenantId_status_idx" ON "EInvoiceFlow"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoiceFlow_eInvoiceId_sourceKey_key" ON "EInvoiceFlow"("eInvoiceId", "sourceKey");

-- CreateIndex
CREATE INDEX "EInvoiceEvent_eInvoiceId_occurredAt_idx" ON "EInvoiceEvent"("eInvoiceId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "EInvoiceEvent_tenantId_externalId_key" ON "EInvoiceEvent"("tenantId", "externalId");

-- AddForeignKey
ALTER TABLE "EInvoicingAccount" ADD CONSTRAINT "EInvoicingAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoice" ADD CONSTRAINT "EInvoice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoice" ADD CONSTRAINT "EInvoice_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoice" ADD CONSTRAINT "EInvoice_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoiceFlow" ADD CONSTRAINT "EInvoiceFlow_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoiceFlow" ADD CONSTRAINT "EInvoiceFlow_eInvoiceId_fkey" FOREIGN KEY ("eInvoiceId") REFERENCES "EInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoiceEvent" ADD CONSTRAINT "EInvoiceEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EInvoiceEvent" ADD CONSTRAINT "EInvoiceEvent_eInvoiceId_fkey" FOREIGN KEY ("eInvoiceId") REFERENCES "EInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- An electronic invoice is that of one document.
ALTER TABLE "EInvoice" ADD CONSTRAINT "EInvoice_one_document_check"
  CHECK (num_nonnulls("invoiceId", "creditNoteId") = 1);

-- One file at a time is on its way for a document.
CREATE UNIQUE INDEX "EInvoiceFlow_one_live_document_key"
  ON "EInvoiceFlow" ("eInvoiceId") WHERE "kind" = 'DOCUMENT' AND "status" <> 'FAILED';
