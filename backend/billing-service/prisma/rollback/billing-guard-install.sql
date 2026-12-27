-- Makes the database refuse the wrong billing that an older version would do,
-- by its jobs, run by hand or not, or by a manual invoice:
--
--   * bill a free trial, or a period that starts while the service is suspended;
--   * renew with a wrong period end, which moves a billing day at the end of a
--     month (31 Oct -> 30 Nov -> 30 Dec instead of 31 Dec);
--   * renew or reactivate a subscription whose service is suspended;
--   * issue an invoice without the VAT of a company that chose a VAT regime;
--   * renew without the change of plan or quantity that waits for the period, or
--     bill a period without its quantity or its discount;
--   * void an invoice without its credit note, or pay one that is partly settled
--     as if nothing had been.
--
-- Everything else, correct renewals included, goes through. The current version
-- never does any of this, so the guard changes nothing for it and can stay.
-- See "Rollback Of The Suspensions" in docs/operations.md.
BEGIN;

-- Same rule as src/subscriptions/billing-period.ts.
CREATE OR REPLACE FUNCTION billing_guard_period_end(
  period_start timestamp, anchor timestamp, unit text, unit_count int
) RETURNS timestamp LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  target_month timestamp;
  billing_day int := extract(day FROM period_start);
BEGIN
  IF unit = 'DAY' THEN
    RETURN period_start + make_interval(days => unit_count);
  ELSIF unit = 'WEEK' THEN
    RETURN period_start + make_interval(days => 7 * unit_count);
  END IF;

  -- Moved to the last day of a short month: returns to the billing day.
  IF extract(day FROM period_start + interval '1 day') = 1 THEN
    billing_day := greatest(billing_day, extract(day FROM anchor)::int);
  END IF;

  target_month := date_trunc('month', period_start) + make_interval(
    months => CASE unit WHEN 'YEAR' THEN 12 ELSE 1 END * unit_count
  );

  RETURN target_month
    + make_interval(days => least(
        billing_day,
        extract(day FROM target_month + interval '1 month - 1 day')::int
      ) - 1)
    + (period_start - date_trunc('day', period_start));
END $$;

CREATE OR REPLACE FUNCTION billing_guard_is_wrong_renewal(
  before "Subscription", after "Subscription"
) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT after."currentPeriodStart" = before."currentPeriodEnd"
    AND after."currentPeriodEnd" <> before."currentPeriodEnd"
    AND (
      after."currentPeriodEnd" <> billing_guard_period_end(
        after."currentPeriodStart",
        COALESCE(after."billingAnchor", after."trialEnd", after."startDate"),
        after."intervalSnapshot"::text,
        after."intervalCountSnapshot"
      )
      -- The current version applies it first.
      OR EXISTS (
        SELECT 1 FROM "SubscriptionChange" c
        WHERE c."subscriptionId" = after."id"
          AND c."appliedAt" IS NULL AND c."canceledAt" IS NULL
      )
    )
$$;

-- Tells the invoice trigger, in the same transaction, that the renewal is wrong.
CREATE OR REPLACE FUNCTION billing_guard_note_renewal()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF billing_guard_is_wrong_renewal(OLD, NEW) THEN
    PERFORM set_config('billing_guard.wrong_renewal', NEW."id"::text, true);
  END IF;
  RETURN NEW;
END $$;

-- Reported as a duplicate of the period, which the older versions already handle:
-- their jobs skip the subscription, with everything written for it, and go on
-- with the next ones. A manual invoice gets a 409.
CREATE OR REPLACE FUNCTION billing_guard_check_invoice()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  reason text;
BEGIN
  IF current_setting('billing_guard.wrong_renewal', true) = NEW."subscriptionId"::text THEN
    reason := 'wrong end, plan or quantity of the renewed period';
  ELSIF EXISTS (
    SELECT 1 FROM "Subscription" s
    WHERE s."id" = NEW."subscriptionId"
      AND NEW."periodStart" < date_trunc('day', s."trialEnd")
  ) THEN
    reason := 'free trial';
  ELSIF EXISTS (
    SELECT 1 FROM "SubscriptionSuspension" x
    WHERE x."subscriptionId" = NEW."subscriptionId"
      AND x."suspendedAt" <= NEW."periodStart"
      AND (x."endedAt" IS NULL OR x."endedAt" > NEW."periodStart")
  ) THEN
    reason := 'suspended service';
  ELSIF NEW."snapshot" IS NULL AND EXISTS (
    SELECT 1 FROM "TenantSettings" t
    WHERE t."tenantId" = NEW."tenantId" AND t."vatRegime" IS NOT NULL
  ) THEN
    reason := 'VAT missing';
  -- The current version always writes the snapshot.
  ELSIF NEW."snapshot" IS NULL AND (
    EXISTS (
      SELECT 1 FROM "Subscription" s
      WHERE s."id" = NEW."subscriptionId" AND s."quantity" > 1
    )
    OR EXISTS (
      SELECT 1 FROM "SubscriptionDiscount" d
      WHERE d."subscriptionId" = NEW."subscriptionId"
        AND d."startsAt" <= NEW."periodStart"
        AND (d."endsAt" IS NULL OR d."endsAt" > NEW."periodStart")
    )
  ) THEN
    reason := 'quantity or discount missing';
  ELSE
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'billing guard: subscription % not billed from %, %',
    NEW."subscriptionId", NEW."periodStart", reason
  USING
    ERRCODE = 'unique_violation',
    CONSTRAINT = 'Invoice_tenantId_subscriptionId_periodStart_periodEnd_key',
    DETAIL = 'Key ("tenantId", "subscriptionId", "periodStart", "periodEnd")=(refused by the billing guard) already exists.';
END $$;

-- For the writes that come without an invoice. Checked at the end of the
-- transaction: a suspension or a resumption writes in several steps.
CREATE OR REPLACE FUNCTION billing_guard_check_subscription()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF billing_guard_is_wrong_renewal(OLD, NEW) THEN
    RAISE EXCEPTION 'billing guard: wrong end, plan or quantity of the renewed period of subscription %', NEW."id"
    USING ERRCODE = 'check_violation';
  END IF;

  -- The final status, because the transaction can change the row several times.
  IF EXISTS (
    SELECT 1
    FROM "SubscriptionSuspension" x
    JOIN "Subscription" s ON s."id" = x."subscriptionId"
    WHERE x."subscriptionId" = NEW."id"
      AND x."endedAt" IS NULL
      AND (
        s."status" = 'ACTIVE'
        OR (
          NEW."currentPeriodEnd" <> OLD."currentPeriodEnd"
          AND NEW."currentPeriodStart" >= x."suspendedAt"
        )
      )
  ) THEN
    RAISE EXCEPTION 'billing guard: the service of subscription % is suspended', NEW."id"
    USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END $$;

-- At the end of the transaction too: a payment comes before or after its invoice.
CREATE OR REPLACE FUNCTION billing_guard_check_settlement()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  invoice "Invoice";
  paid bigint;
BEGIN
  SELECT * INTO invoice FROM "Invoice" WHERE "id" = NEW."id";

  IF invoice."status" = 'VOID' AND invoice."amountCredited" < invoice."amountDue" THEN
    RAISE EXCEPTION 'billing guard: invoice % is void without a credit note', NEW."id"
    USING ERRCODE = 'check_violation';
  END IF;

  SELECT
    COALESCE((SELECT sum(p."amount") FROM "Payment" p
      WHERE p."invoiceId" = NEW."id" AND p."status" = 'SUCCESS' AND p."canceledAt" IS NULL), 0)
    - COALESCE((SELECT sum(r."amount") FROM "Refund" r
      WHERE r."invoiceId" = NEW."id" AND r."canceledAt" IS NULL), 0)
  INTO paid;

  -- Marked as paid by hand, an older version records no payment: only wrong when
  -- something was already paid or credited.
  IF invoice."amountPaid" <> paid AND (paid <> 0 OR invoice."amountCredited" > 0) THEN
    RAISE EXCEPTION 'billing guard: invoice % is already partly settled', NEW."id"
    USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS billing_guard_check_settlement ON "Invoice";
CREATE CONSTRAINT TRIGGER billing_guard_check_settlement
AFTER UPDATE ON "Invoice"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (
  NEW."snapshot" IS NOT NULL
  AND (OLD."status", OLD."amountPaid") IS DISTINCT FROM (NEW."status", NEW."amountPaid")
) EXECUTE FUNCTION billing_guard_check_settlement();

DROP TRIGGER IF EXISTS billing_guard_note_renewal ON "Subscription";
CREATE TRIGGER billing_guard_note_renewal
BEFORE UPDATE ON "Subscription"
FOR EACH ROW EXECUTE FUNCTION billing_guard_note_renewal();

DROP TRIGGER IF EXISTS billing_guard_check_subscription ON "Subscription";
CREATE CONSTRAINT TRIGGER billing_guard_check_subscription
AFTER UPDATE ON "Subscription"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION billing_guard_check_subscription();

DROP TRIGGER IF EXISTS billing_guard_check_invoice ON "Invoice";
CREATE TRIGGER billing_guard_check_invoice
BEFORE INSERT ON "Invoice"
FOR EACH ROW EXECUTE FUNCTION billing_guard_check_invoice();

COMMIT;
