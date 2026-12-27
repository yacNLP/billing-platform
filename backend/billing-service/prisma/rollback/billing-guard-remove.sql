-- Removes what billing-guard-install.sql created. No data is changed.
BEGIN;

DROP TRIGGER IF EXISTS billing_guard_note_renewal ON "Subscription";
DROP TRIGGER IF EXISTS billing_guard_check_subscription ON "Subscription";
DROP TRIGGER IF EXISTS billing_guard_check_invoice ON "Invoice";
DROP TRIGGER IF EXISTS billing_guard_check_settlement ON "Invoice";
DROP FUNCTION IF EXISTS billing_guard_check_settlement();
DROP FUNCTION IF EXISTS billing_guard_note_renewal();
DROP FUNCTION IF EXISTS billing_guard_check_subscription();
DROP FUNCTION IF EXISTS billing_guard_check_invoice();
DROP FUNCTION IF EXISTS billing_guard_is_wrong_renewal("Subscription", "Subscription");
DROP FUNCTION IF EXISTS billing_guard_period_end(timestamp, timestamp, text, int);

COMMIT;
