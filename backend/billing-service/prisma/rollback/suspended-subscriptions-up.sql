-- Run AFTER redeploying the version with the SUSPENDED status, to undo
-- suspended-subscriptions-down.sql.
BEGIN;

-- Canceled or expired in the meantime: the suspension ended with the service.
UPDATE "SubscriptionSuspension" x
SET "endedAt" = GREATEST(x."suspendedAt", COALESCE(s."endedAt", CURRENT_TIMESTAMP)),
    "endReason" = s."status"::text::"SuspensionEndReason",
    "updatedAt" = CURRENT_TIMESTAMP
FROM "Subscription" s
WHERE s."id" = x."subscriptionId"
  AND x."endedAt" IS NULL
  AND s."status" IN ('CANCELED', 'EXPIRED');

UPDATE "Subscription" s
SET "status" = 'SUSPENDED', "updatedAt" = CURRENT_TIMESTAMP
FROM "SubscriptionSuspension" x
WHERE x."subscriptionId" = s."id"
  AND x."endedAt" IS NULL
  AND s."status" = 'PAST_DUE';

-- An older version voids an invoice without closing its regularization.
UPDATE "InvoiceRegularization" r
SET "resolution" = 'VOIDED',
    "note" = 'Voided while an older version was running',
    "resolvedAt" = COALESCE(i."voidedAt", CURRENT_TIMESTAMP)
FROM "Invoice" i
WHERE i."id" = r."invoiceId" AND r."resolvedAt" IS NULL AND i."status" = 'VOID';

-- Expected to be empty. Any row was changed by hand: decide on it in the app.
SELECT s."tenantId", s."id" AS "subscriptionId", s."status"
FROM "Subscription" s
JOIN "SubscriptionSuspension" x ON x."subscriptionId" = s."id"
WHERE x."endedAt" IS NULL AND s."status" <> 'SUSPENDED'
ORDER BY s."tenantId", s."id";

COMMIT;
