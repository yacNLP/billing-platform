-- Run BEFORE redeploying a version that does not know the SUSPENDED status: it
-- cannot read a row that has it. See "Rollback Of The Suspensions" in
-- docs/operations.md.
--
-- Needs billing-guard-install.sql first, and changes nothing without it: that
-- version would otherwise bill free trials and move billing days.
--
-- Nothing is deleted. The suspensions stay open in "SubscriptionSuspension",
-- which is what suspended-subscriptions-up.sql uses to restore the status.
BEGIN;

DO $$
BEGIN
  IF (
    SELECT count(*) FROM pg_trigger
    WHERE tgname LIKE 'billing_guard_%' AND tgenabled = 'O'
      AND tgrelid IN ('"Subscription"'::regclass, '"Invoice"'::regclass)
  ) <> 3 THEN
    RAISE EXCEPTION 'Run billing-guard-install.sql first';
  END IF;
END $$;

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
