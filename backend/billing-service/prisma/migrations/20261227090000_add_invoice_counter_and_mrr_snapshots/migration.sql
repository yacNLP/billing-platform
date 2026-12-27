-- The last number given, instead of a search in all the invoices each time.
ALTER TABLE "Tenant" ADD COLUMN "lastInvoiceNumber" INTEGER NOT NULL DEFAULT 0;

UPDATE "Tenant" t
SET "lastInvoiceNumber" = numbered."last"
FROM (
  SELECT "tenantId", MAX(SUBSTRING("invoiceNumber" FROM '[0-9]+$')::int) AS "last"
  FROM "Invoice"
  WHERE "invoiceNumber" ~ ('^INV-' || "tenantId" || '-[0-9]{6,9}$')
  GROUP BY "tenantId"
) numbered
WHERE numbered."tenantId" = t."id";

-- Also finds the last invoice of a tenant. Replaces the index on the tenant.
CREATE INDEX "Invoice_tenantId_id_idx" ON "Invoice"("tenantId", "id");
DROP INDEX "Invoice_tenantId_idx";

CREATE TABLE "MrrSnapshot" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "day" DATE NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "activeMrr" INTEGER NOT NULL,
    "pastDueMrr" INTEGER NOT NULL,
    "suspendedMrr" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MrrSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MrrSnapshot_tenantId_day_currency_key" ON "MrrSnapshot"("tenantId", "day", "currency");

ALTER TABLE "MrrSnapshot" ADD CONSTRAINT "MrrSnapshot_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
