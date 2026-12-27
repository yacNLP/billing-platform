-- CreateEnum
CREATE TYPE "VatRegime" AS ENUM ('STANDARD', 'EXEMPT');

-- CreateEnum
CREATE TYPE "VatTreatment" AS ENUM ('DOMESTIC', 'REVERSE_CHARGE', 'OUTSIDE_EU');

-- CreateEnum
CREATE TYPE "OperationCategory" AS ENUM ('SERVICES', 'GOODS', 'MIXED');

-- DropIndex
DROP INDEX "Invoice_tenantId_subscriptionId_periodStart_periodEnd_key";

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "addressLine1" TEXT,
ADD COLUMN     "addressLine2" TEXT,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "country" VARCHAR(2),
ADD COLUMN     "locale" VARCHAR(5) NOT NULL DEFAULT 'fr',
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "siren" VARCHAR(9),
ADD COLUMN     "vatNumber" VARCHAR(20),
ADD COLUMN     "vatTreatment" "VatTreatment" NOT NULL DEFAULT 'DOMESTIC';

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "amountCredited" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "amountExclTax" INTEGER,
ADD COLUMN     "amountTax" INTEGER,
ADD COLUMN     "snapshot" JSONB;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "canceledAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "lastCreditNoteNumber" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "TenantSettings" ADD COLUMN     "isVatOnDebits" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "latePaymentTerms" TEXT,
ADD COLUMN     "legalForm" TEXT,
ADD COLUMN     "operationCategory" "OperationCategory" NOT NULL DEFAULT 'SERVICES',
ADD COLUMN     "registerCity" TEXT,
ADD COLUMN     "shareCapital" TEXT,
ADD COLUMN     "siren" VARCHAR(9),
ADD COLUMN     "vatRate" INTEGER NOT NULL DEFAULT 2000,
ADD COLUMN     "vatRegime" "VatRegime";

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "invoiceId" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitAmount" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "vatRate" INTEGER,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNote" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "invoiceId" INTEGER NOT NULL,
    "creditNoteNumber" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "amount" INTEGER NOT NULL,
    "amountExclTax" INTEGER,
    "amountTax" INTEGER,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNoteLine" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "creditNoteId" INTEGER NOT NULL,
    "invoiceLineId" INTEGER,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "vatRate" INTEGER,

    CONSTRAINT "CreditNoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "invoiceId" INTEGER NOT NULL,
    "paymentId" INTEGER,
    "amount" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT,
    "refundedAt" TIMESTAMP(3) NOT NULL,
    "canceledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoredDocument" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "invoiceId" INTEGER,
    "creditNoteId" INTEGER,
    "filename" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoredDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoiceLine_tenantId_idx" ON "InvoiceLine"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceLine_invoiceId_position_key" ON "InvoiceLine"("invoiceId", "position");

-- CreateIndex
CREATE INDEX "CreditNote_invoiceId_idx" ON "CreditNote"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_tenantId_creditNoteNumber_key" ON "CreditNote"("tenantId", "creditNoteNumber");

-- CreateIndex
CREATE INDEX "CreditNoteLine_tenantId_idx" ON "CreditNoteLine"("tenantId");

-- CreateIndex
CREATE INDEX "CreditNoteLine_invoiceLineId_idx" ON "CreditNoteLine"("invoiceLineId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNoteLine_creditNoteId_position_key" ON "CreditNoteLine"("creditNoteId", "position");

-- CreateIndex
CREATE INDEX "Refund_tenantId_idx" ON "Refund"("tenantId");

-- CreateIndex
CREATE INDEX "Refund_invoiceId_idx" ON "Refund"("invoiceId");

-- CreateIndex
CREATE INDEX "Refund_paymentId_idx" ON "Refund"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "StoredDocument_invoiceId_key" ON "StoredDocument"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "StoredDocument_creditNoteId_key" ON "StoredDocument"("creditNoteId");

-- CreateIndex
CREATE INDEX "StoredDocument_tenantId_idx" ON "StoredDocument"("tenantId");

-- CreateIndex
CREATE INDEX "Invoice_tenantId_subscriptionId_periodStart_idx" ON "Invoice"("tenantId", "subscriptionId", "periodStart");

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteLine" ADD CONSTRAINT "CreditNoteLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteLine" ADD CONSTRAINT "CreditNoteLine_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteLine" ADD CONSTRAINT "CreditNoteLine_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "InvoiceLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredDocument" ADD CONSTRAINT "StoredDocument_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredDocument" ADD CONSTRAINT "StoredDocument_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredDocument" ADD CONSTRAINT "StoredDocument_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Two invoices never bill the same period, except to correct one that was voided
-- or credited in full.
CREATE UNIQUE INDEX "Invoice_one_per_period_key"
ON "Invoice" ("tenantId", "subscriptionId", "periodStart", "periodEnd")
WHERE "status" <> 'VOID' AND "amountCredited" < "amountDue";

-- NOT VALID: applies to every new write, and does not read the existing rows.
ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_amountPaid_check" CHECK ("amountPaid" >= 0) NOT VALID,
  ADD CONSTRAINT "Invoice_amountCredited_check"
    CHECK ("amountCredited" BETWEEN 0 AND "amountDue") NOT VALID,
  ADD CONSTRAINT "Invoice_total_check"
    CHECK ("amountExclTax" IS NULL OR "amountExclTax" + "amountTax" = "amountDue") NOT VALID;

-- An issued document is corrected by another one, never changed.
CREATE FUNCTION refuse_issued_document_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'An issued document cannot change (% %)', TG_TABLE_NAME, OLD."id"
    USING ERRCODE = 'integrity_constraint_violation';
END $$;

CREATE TRIGGER invoice_is_frozen BEFORE UPDATE ON "Invoice"
FOR EACH ROW WHEN (
  OLD."snapshot" IS NOT NULL AND (
    OLD."invoiceNumber", OLD."customerId", OLD."subscriptionId", OLD."currency",
    OLD."amountDue", OLD."amountExclTax", OLD."amountTax", OLD."snapshot"
  ) IS DISTINCT FROM (
    NEW."invoiceNumber", NEW."customerId", NEW."subscriptionId", NEW."currency",
    NEW."amountDue", NEW."amountExclTax", NEW."amountTax", NEW."snapshot"
  )
) EXECUTE FUNCTION refuse_issued_document_change();

CREATE TRIGGER invoice_line_is_frozen BEFORE UPDATE ON "InvoiceLine"
FOR EACH ROW EXECUTE FUNCTION refuse_issued_document_change();

CREATE TRIGGER credit_note_is_frozen BEFORE UPDATE ON "CreditNote"
FOR EACH ROW EXECUTE FUNCTION refuse_issued_document_change();

CREATE TRIGGER credit_note_line_is_frozen BEFORE UPDATE ON "CreditNoteLine"
FOR EACH ROW EXECUTE FUNCTION refuse_issued_document_change();

CREATE TRIGGER stored_document_is_frozen BEFORE UPDATE ON "StoredDocument"
FOR EACH ROW EXECUTE FUNCTION refuse_issued_document_change();
