-- Run BEFORE redeploying a version that does not know the SUSPENDED status: it
-- cannot read a row that has it. See "Rollback of the suspensions" in
-- docs/operations.md.
--
-- Nothing is deleted. The suspensions stay open in "SubscriptionSuspension",
-- which is what suspended-subscriptions-up.sql uses to restore the status.
BEGIN;

UPDATE "Subscription"
SET "status" = 'PAST_DUE', "updatedAt" = CURRENT_TIMESTAMP
WHERE "status" = 'SUSPENDED';

-- To follow by hand while the previous version runs.
SELECT s."tenantId", s."id" AS "subscriptionId", s."customerId", x."suspendedAt"
FROM "Subscription" s
JOIN "SubscriptionSuspension" x ON x."subscriptionId" = s."id"
WHERE x."endedAt" IS NULL
ORDER BY s."tenantId", s."id";

COMMIT;
