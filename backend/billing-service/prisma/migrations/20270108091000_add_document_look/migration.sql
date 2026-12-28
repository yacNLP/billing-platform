-- CreateTable
CREATE TABLE "DocumentLogo" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "contentType" VARCHAR(20) NOT NULL,
    "content" BYTEA NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentLogo_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "TenantSettings" ADD COLUMN     "accentColor" VARCHAR(7),
ADD COLUMN     "documentNote" TEXT,
ADD COLUMN     "logoId" INTEGER,
ADD COLUMN     "paymentTermsText" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "DocumentLogo_tenantId_sha256_key" ON "DocumentLogo"("tenantId", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentLogo_id_tenantId_key" ON "DocumentLogo"("id", "tenantId");

-- AddForeignKey
ALTER TABLE "DocumentLogo" ADD CONSTRAINT "DocumentLogo_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantSettings" ADD CONSTRAINT "TenantSettings_logoId_tenantId_fkey" FOREIGN KEY ("logoId", "tenantId") REFERENCES "DocumentLogo"("id", "tenantId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- The issued documents name their logo: its picture never changes.
CREATE TRIGGER document_logo_is_frozen BEFORE UPDATE ON "DocumentLogo"
FOR EACH ROW EXECUTE FUNCTION refuse_issued_document_change();
