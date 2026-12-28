-- What a company writes in its emails instead of the default text. No row: the
-- default one.
CREATE TABLE "EmailWording" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "kind" VARCHAR(30) NOT NULL,
    "locale" VARCHAR(2) NOT NULL,
    "subject" VARCHAR(150),
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailWording_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailWording_tenantId_kind_locale_key" ON "EmailWording"("tenantId", "kind", "locale");

ALTER TABLE "EmailWording" ADD CONSTRAINT "EmailWording_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
