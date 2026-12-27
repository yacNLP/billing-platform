-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "portalBlockedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "isCanceledByCustomer" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TenantSettings" ADD COLUMN     "canCustomersCancel" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isPortalEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "portalKey" VARCHAR(32);

-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "customerId" INTEGER;

-- CreateTable
CREATE TABLE "PortalLink" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PortalLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalSession" (
    "id" SERIAL NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userAgent" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortalSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentMethodSetup" (
    "id" SERIAL NOT NULL,
    "reference" TEXT NOT NULL,
    "tenantId" INTEGER NOT NULL,
    "customerId" INTEGER NOT NULL,
    "stripeAccountId" TEXT NOT NULL,
    "checkoutSessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentMethodSetup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PortalLink_tokenHash_key" ON "PortalLink"("tokenHash");

-- CreateIndex
CREATE INDEX "PortalLink_tenantId_idx" ON "PortalLink"("tenantId");

-- CreateIndex
CREATE INDEX "PortalLink_customerId_createdAt_idx" ON "PortalLink"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PortalSession_tokenHash_key" ON "PortalSession"("tokenHash");

-- CreateIndex
CREATE INDEX "PortalSession_tenantId_idx" ON "PortalSession"("tenantId");

-- CreateIndex
CREATE INDEX "PortalSession_customerId_idx" ON "PortalSession"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethodSetup_reference_key" ON "PaymentMethodSetup"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethodSetup_checkoutSessionId_key" ON "PaymentMethodSetup"("checkoutSessionId");

-- CreateIndex
CREATE INDEX "PaymentMethodSetup_tenantId_idx" ON "PaymentMethodSetup"("tenantId");

-- CreateIndex
CREATE INDEX "PaymentMethodSetup_customerId_idx" ON "PaymentMethodSetup"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "TenantSettings_portalKey_key" ON "TenantSettings"("portalKey");

-- CreateIndex
CREATE INDEX "EmailMessage_customerId_idx" ON "EmailMessage"("customerId");

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalLink" ADD CONSTRAINT "PortalLink_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalLink" ADD CONSTRAINT "PortalLink_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalSession" ADD CONSTRAINT "PortalSession_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalSession" ADD CONSTRAINT "PortalSession_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethodSetup" ADD CONSTRAINT "PaymentMethodSetup_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethodSetup" ADD CONSTRAINT "PaymentMethodSetup_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A customer has a single page open to change their payment method: an older one
-- cannot undo a later choice.
CREATE UNIQUE INDEX "PaymentMethodSetup_one_open_key" ON "PaymentMethodSetup"("customerId") WHERE "closedAt" IS NULL;

-- An open portal has an address.
ALTER TABLE "TenantSettings" ADD CONSTRAINT "TenantSettings_portal_key_check" CHECK (NOT "isPortalEnabled" OR "portalKey" IS NOT NULL);
