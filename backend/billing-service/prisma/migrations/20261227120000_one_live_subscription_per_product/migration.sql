-- One live subscription per tenant, customer and product, instead of one ACTIVE
-- subscription per customer. No subscription is closed: those that break the
-- rule are marked, and wait for the decision of an admin.

-- The rollback guard, if installed, has deferred checks: without this, the
-- updates below would leave them pending and block the changes of the table.
SET CONSTRAINTS ALL IMMEDIATE;

ALTER TABLE "TenantSettings"
  ADD COLUMN "suspensionDecisionDays" INTEGER NOT NULL DEFAULT 15;

ALTER TABLE "Subscription"
  ADD COLUMN "productId" INTEGER,
  ADD COLUMN "isReplaced" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Subscription" s
SET "productId" = p."productId"
FROM "Plan" p
WHERE p."id" = s."planId";

-- The product always comes from the plan. An older version, which does not know
-- the column, can still create a subscription during a deploy or a rollback.
CREATE FUNCTION set_subscription_product() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT "productId" INTO NEW."productId" FROM "Plan" WHERE "id" = NEW."planId";
  RETURN NEW;
END $$;

CREATE TRIGGER set_subscription_product
BEFORE INSERT OR UPDATE OF "planId", "productId" ON "Subscription"
FOR EACH ROW EXECUTE FUNCTION set_subscription_product();

ALTER TABLE "Subscription" ALTER COLUMN "productId" SET NOT NULL;
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 1. The late subscriptions with a newer one, whatever its product: they were
--    already set aside, and must not be billed again on their own.
UPDATE "Subscription" old
SET "isReplaced" = true
WHERE old."status" IN ('PAST_DUE', 'SUSPENDED')
  AND EXISTS (
    SELECT 1 FROM "Subscription" newer
    WHERE newer."tenantId" = old."tenantId"
      AND newer."customerId" = old."customerId"
      AND newer."id" > old."id"
  );

-- 2. What still breaks the new rule. The ACTIVE one is kept, else the newest.
UPDATE "Subscription" s
SET "isReplaced" = true
FROM (
  SELECT "id", row_number() OVER (
    PARTITION BY "tenantId", "customerId", "productId"
    ORDER BY ("status" = 'ACTIVE') DESC, "id" DESC
  ) AS "position"
  FROM "Subscription"
  WHERE "status" IN ('ACTIVE', 'PAST_DUE', 'SUSPENDED') AND NOT "isReplaced"
) live
WHERE live."id" = s."id" AND live."position" > 1;

DROP INDEX "Subscription_one_active_per_customer_key";
CREATE UNIQUE INDEX "Subscription_one_live_per_product_key"
ON "Subscription"("tenantId", "customerId", "productId")
WHERE "status" IN ('ACTIVE', 'PAST_DUE', 'SUSPENDED') AND NOT "isReplaced";

CREATE INDEX "Subscription_productId_idx" ON "Subscription"("productId");
