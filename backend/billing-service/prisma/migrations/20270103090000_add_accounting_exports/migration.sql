-- CreateEnum
CREATE TYPE "AccountingFileFormat" AS ENUM ('FEC', 'CSV');

-- CreateTable
CREATE TABLE "AccountingSettings" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "salesJournal" VARCHAR(6) NOT NULL,
    "bankJournal" VARCHAR(6) NOT NULL,
    "customersAccount" VARCHAR(20) NOT NULL,
    "salesAccount" VARCHAR(20) NOT NULL,
    "salesAbroadAccount" VARCHAR(20) NOT NULL,
    "taxAccount" VARCHAR(20) NOT NULL,
    "bankAccount" VARCHAR(20) NOT NULL,
    "onlinePaymentsAccount" VARCHAR(20) NOT NULL,
    "feesAccount" VARCHAR(20) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountingExport" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "format" "AccountingFileFormat" NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "entries" INTEGER NOT NULL,
    "total" BIGINT NOT NULL,
    "filename" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "entriesSha256" VARCHAR(64) NOT NULL,
    "createdByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountingExport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountingSettings_tenantId_key" ON "AccountingSettings"("tenantId");

-- CreateIndex
CREATE INDEX "AccountingExport_tenantId_startsOn_idx" ON "AccountingExport"("tenantId", "startsOn");

-- AddForeignKey
ALTER TABLE "AccountingSettings" ADD CONSTRAINT "AccountingSettings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExport" ADD CONSTRAINT "AccountingExport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountingExport" ADD CONSTRAINT "AccountingExport_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

