-- Read-only check of a database, to run before and after a production deploy.
-- See docs/production-deployment.md.
--
--   scripts/check-production.sh <file to write>
--
-- It writes nothing: PostgreSQL itself refuses any write in this transaction. It
-- works on every schema from the one in production, before the suspensions, to the
-- current one, and shows ids and totals only, never a name or an email.
--
-- Exit code: 0 when nothing blocks the deploy, 3 otherwise.

\set ON_ERROR_STOP on
\pset footer off
\set QUIET on
\pset null '-'

-- Everything is local to the transaction: a session setting could stay on a
-- pooled connection, and reach the application.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '2s';

SELECT
  to_regclass('"SubscriptionSuspension"') IS NOT NULL AS suspensions_exist,
  to_regclass('"Subscription_one_live_per_product_key"') IS NOT NULL AS contracts_exist,
  to_regclass('"CreditNote"') IS NOT NULL AS credits_exist,
  to_regclass('"SubscriptionChange"') IS NOT NULL AS changes_exist,
  to_regclass('"Membership"') IS NOT NULL AS memberships_exist,
  EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = '"Tenant"'::regclass AND attname = 'closedAt' AND NOT attisdropped
  ) AS closing_exists,
  -- Added by older-version-sign-in-open.sql, next to the one that replaced it.
  (
    SELECT count(*) FROM pg_attribute
    WHERE attrelid = '"User"'::regclass AND attname IN ('password', 'passwordHash')
      AND NOT attisdropped
  ) = 2 AS older_version_is_let_in
\gset

\echo
\echo '== Database'
SELECT
  current_database() AS "database",
  current_setting('server_version') AS "version",
  pg_size_pretty(pg_database_size(current_database())) AS "size",
  to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS "checked at (UTC)";

\echo '== Migrations, latest first'
SELECT
  migration_name AS "migration",
  CASE
    WHEN rolled_back_at IS NOT NULL THEN 'rolled back'
    WHEN finished_at IS NULL THEN 'FAILED'
    ELSE 'applied'
  END AS "state"
FROM _prisma_migrations
ORDER BY started_at DESC
LIMIT 5;

\echo '== Volumes. Compare them before and after: a deploy changes none of them'
SELECT
  (SELECT count(*) FROM "Tenant") AS tenants,
  (SELECT count(*) FROM "User") AS users,
  (SELECT count(*) FROM "Customer") AS customers,
  (SELECT count(*) FROM "Subscription") AS subscriptions,
  (SELECT count(*) FROM "Invoice") AS invoices,
  (SELECT count(*) FROM "Payment") AS payments;

SELECT "status"::text AS "subscription status", count(*)
FROM "Subscription" GROUP BY 1 ORDER BY 1;

SELECT
  "status"::text AS "invoice status",
  "currency",
  count(*),
  sum("amountDue") AS "due",
  sum("amountPaid") AS "paid"
FROM "Invoice" GROUP BY 1, 2 ORDER BY 1, 2;

-- Without the suspensions, these are empty.
\if :suspensions_exist
  \set suspended_ids 'SELECT x."subscriptionId" FROM "SubscriptionSuspension" x WHERE x."endedAt" IS NULL'
  \set pending_ids 'SELECT r."invoiceId" FROM "InvoiceRegularization" r WHERE r."resolvedAt" IS NULL'
\else
  \set suspended_ids 'SELECT 0 WHERE false'
  \set pending_ids 'SELECT 0 WHERE false'
\endif
-- The subscriptions that wait for a decision. Before the migration, those that it
-- will mark: same rules as 20261227120000_one_live_subscription_per_product.
\if :contracts_exist
  \set replaced_ids 'SELECT s."id" FROM "Subscription" s WHERE s."isReplaced"'
\else
  SELECT $$
    WITH late AS (
      SELECT old."id" FROM "Subscription" old
      WHERE old."status"::text IN ('PAST_DUE', 'SUSPENDED') AND EXISTS (
        SELECT 1 FROM "Subscription" newer
        WHERE newer."tenantId" = old."tenantId"
          AND newer."customerId" = old."customerId"
          AND newer."id" > old."id"
      )
    )
    SELECT "id" FROM late
    UNION
    SELECT "id" FROM (
      SELECT s."id", row_number() OVER (
        PARTITION BY s."tenantId", s."customerId", p."productId"
        ORDER BY (s."status" = 'ACTIVE') DESC, s."id" DESC
      ) AS "position"
      FROM "Subscription" s JOIN "Plan" p ON p."id" = s."planId"
      WHERE s."status"::text IN ('ACTIVE', 'PAST_DUE', 'SUSPENDED')
        AND s."id" NOT IN (SELECT "id" FROM late)
    ) live WHERE "position" > 1
  $$ AS replaced_ids
  \gset
\endif
-- Without the credit notes, there is no refund and no canceled payment either.
\if :credits_exist
  \set credited 'i."amountCredited"'
  \set payment_counts 'y."canceledAt" IS NULL'
  \set refunds 'SELECT r."invoiceId", r."tenantId", r."amount" FROM "Refund" r WHERE r."canceledAt" IS NULL'
  \set credit_notes 'SELECT c."invoiceId", c."tenantId", c."amount" FROM "CreditNote" c'
\else
  \set credited 0
  \set payment_counts true
  \set refunds 'SELECT 0 AS "invoiceId", 0 AS "tenantId", 0 AS "amount" WHERE false'
  \set credit_notes 'SELECT 0 AS "invoiceId", 0 AS "tenantId", 0 AS "amount" WHERE false'
\endif
-- The invoice of a change completes the one of the period, for the same days.
\if :changes_exist
  \set covers_period 'i."subscriptionChangeId" IS NULL'
\else
  \set covers_period true
\endif
-- The role of a user is only right before the memberships.
\if :memberships_exist
  \set admins 'SELECT m."tenantId" FROM "Membership" m WHERE m."role" = \'ADMIN\''
\else
  \set admins 'SELECT u."tenantId" FROM "User" u WHERE u."role" = \'ADMIN\''
\endif
-- Nothing is billed there any more, and nobody can decide anything.
\if :closing_exists
  \set closed_ids 'SELECT t."id" FROM "Tenant" t WHERE t."closedAt" IS NOT NULL'
\else
  \set closed_ids 'SELECT 0 WHERE false'
\endif
SELECT
  count(*) AS guard_triggers,
  count(*) IN (0, 4) AS is_guard_whole
FROM pg_trigger
WHERE tgenabled = 'O' AND tgname IN (
  'billing_guard_check_settlement', 'billing_guard_note_renewal',
  'billing_guard_check_subscription', 'billing_guard_check_invoice'
)
\gset
-- One row per check. BLOCKING: do not deploy before it is understood.
-- REVIEW: expected, but somebody has to decide after the deploy.
WITH
live AS (
  SELECT
    s.*,
    s."intervalCountSnapshot" * CASE s."intervalSnapshot"::text
      WHEN 'DAY' THEN interval '1 day'
      WHEN 'WEEK' THEN interval '7 days'
      WHEN 'MONTH' THEN interval '1 month'
      ELSE interval '1 year'
    END AS period
  FROM "Subscription" s
  JOIN "Plan" p ON p."id" = s."planId"
  WHERE s."status"::text IN ('ACTIVE', 'PAST_DUE', 'SUSPENDED')
    AND s."tenantId" NOT IN (:closed_ids)
),
-- Not billed by the new version until an admin decides.
replaced AS (
  SELECT "id" FROM live WHERE "id" IN (:replaced_ids)
),
renewable AS (
  SELECT * FROM live
  WHERE "status"::text IN ('ACTIVE', 'PAST_DUE')
    AND NOT "cancelAtPeriodEnd"
    AND "id" NOT IN (SELECT "id" FROM replaced)
),
refunds AS (:refunds),
credit_notes AS (:credit_notes),
payments AS (
  SELECT "invoiceId", sum("amount") AS total
  FROM "Payment" y WHERE "status" = 'SUCCESS' AND :payment_counts GROUP BY 1
),
-- Same rules as src/invoices/invoice-settlement.ts. A refund counts as soon as it
-- is asked for, before Stripe confirms it.
invoices AS (
  SELECT
    i."id", i."subscriptionId", i."status", i."amountDue", i."amountPaid",
    i."periodStart", i."periodEnd", i."dueAt",
    :credited AS credited,
    i."amountDue" - :credited - i."amountPaid" AS remaining,
    :covers_period AS covers_period,
    payments.total IS NOT NULL AS has_payment,
    coalesce(payments.total, 0) AS paid,
    coalesce(refunded.total, 0) AS refunded,
    coalesce(noted.total, 0) AS noted
  FROM "Invoice" i
  LEFT JOIN payments ON payments."invoiceId" = i."id"
  LEFT JOIN (SELECT "invoiceId", sum("amount") AS total FROM refunds GROUP BY 1) refunded
    ON refunded."invoiceId" = i."id"
  LEFT JOIN (SELECT "invoiceId", sum("amount") AS total FROM credit_notes GROUP BY 1) noted
    ON noted."invoiceId" = i."id"
),
found ("rank", "severity", "check", "id") AS (
  SELECT 1, 'BLOCKING', 'migration that failed', NULL::int
  FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL

  UNION ALL
  SELECT 2, 'BLOCKING', 'index of the single live subscription is missing', NULL
  WHERE to_regclass('"Subscription_one_active_per_customer_key"') IS NULL
    AND to_regclass('"Subscription_one_live_per_product_key"') IS NULL

  UNION ALL
  SELECT 3, 'BLOCKING', 'tenant without an admin', t."id" FROM "Tenant" t
  WHERE t."id" NOT IN (:admins) AND t."id" NOT IN (:closed_ids)

  UNION ALL
  SELECT 4, 'BLOCKING', 'subscription linked to another tenant', s."id"
  FROM "Subscription" s
  JOIN "Customer" c ON c."id" = s."customerId"
  JOIN "Plan" p ON p."id" = s."planId"
  WHERE c."tenantId" <> s."tenantId" OR p."tenantId" <> s."tenantId"

  UNION ALL
  SELECT 5, 'BLOCKING', 'invoice linked to another tenant or customer', i."id"
  FROM "Invoice" i JOIN "Subscription" s ON s."id" = i."subscriptionId"
  WHERE s."tenantId" <> i."tenantId" OR s."customerId" <> i."customerId"

  UNION ALL
  SELECT 6, 'BLOCKING', 'payment linked to another tenant', y."id"
  FROM "Payment" y JOIN "Invoice" i ON i."id" = y."invoiceId"
  WHERE i."tenantId" <> y."tenantId"

  UNION ALL
  SELECT 7, 'BLOCKING', 'invoice whose amounts contradict its status', i."id"
  FROM invoices i
  -- Paid beyond what is due is no contradiction: a credit note came afterwards.
  WHERE i."amountPaid" < 0 OR i.credited NOT BETWEEN 0 AND i."amountDue"
    OR (i."status" = 'PAID' AND i.remaining > 0)
    OR (i."status" IN ('ISSUED', 'OVERDUE') AND i.remaining <= 0 AND i."amountDue" > 0)

  UNION ALL
  SELECT 8, 'BLOCKING', 'suspension that contradicts the subscription status', s."id"
  FROM "Subscription" s
  WHERE (s."status"::text = 'SUSPENDED') <> (s."id" IN (:suspended_ids))

  UNION ALL
  SELECT 9, 'BLOCKING', 'amount paid that contradicts the payments', i."id"
  FROM invoices i
  WHERE i."amountPaid" <> i.paid - i.refunded
    -- Marked as paid by hand in an older version, which records no payment.
    AND NOT (NOT i.has_payment AND i."amountPaid" + i.refunded = i."amountDue")
    -- Paid twice in an older version, which counts it once: see 21.
    AND NOT (i.paid > i."amountDue" AND i."amountPaid" = i."amountDue" - i.refunded)

  UNION ALL
  SELECT 10, 'BLOCKING', 'amount credited that contradicts the credit notes', i."id"
  FROM invoices i WHERE i.credited <> i.noted

  UNION ALL
  SELECT 11, 'BLOCKING', 'refund or credit note linked to another tenant', i."id"
  FROM (SELECT * FROM refunds UNION ALL SELECT * FROM credit_notes) x
  JOIN "Invoice" i ON i."id" = x."invoiceId"
  WHERE i."tenantId" <> x."tenantId"

  UNION ALL
  SELECT 12, 'BLOCKING', 'index of the single invoice per period is missing', NULL
  WHERE to_regclass('"Invoice_one_per_period_key"') IS NULL
    AND to_regclass('"Invoice_tenantId_subscriptionId_periodStart_periodEnd_key"') IS NULL

  UNION ALL
  SELECT 13, 'BLOCKING', 'rollback guard incomplete', NULL WHERE NOT :'is_guard_whole'

  UNION ALL
  SELECT 14, 'BLOCKING', 'an older version can still sign users in', NULL
  WHERE :'older_version_is_let_in'

  UNION ALL
  SELECT 20, 'REVIEW', 'overlapping invoices of a subscription', b."id"
  FROM invoices a JOIN invoices b
    ON b."subscriptionId" = a."subscriptionId" AND b."id" > a."id"
    AND a."periodStart" < b."periodEnd" AND b."periodStart" < a."periodEnd"
  WHERE a."status" <> 'VOID' AND b."status" <> 'VOID'
    AND a.covers_period AND b.covers_period
    -- Credited in full, a period can be billed again.
    AND a.credited < a."amountDue" AND b.credited < b."amountDue"

  UNION ALL
  SELECT 21, 'REVIEW', 'more received than owed, to give back', i."id"
  FROM invoices i
  WHERE i."status" <> 'VOID'
    AND greatest(i.paid - i.refunded, i."amountPaid") > i."amountDue" - i.credited

  UNION ALL
  SELECT 22, 'REVIEW', 'invoice partially paid', i."id" FROM "Invoice" i
  WHERE i."status" IN ('ISSUED', 'OVERDUE') AND i."amountPaid" > 0

  UNION ALL
  SELECT 23, 'REVIEW', 'void invoice with an amount paid', i."id" FROM "Invoice" i
  WHERE i."status" = 'VOID' AND i."amountPaid" > 0

  UNION ALL
  SELECT 24, 'REVIEW', 'replaced subscription, not billed until an admin decides', "id" FROM replaced

  UNION ALL
  SELECT 25, 'REVIEW', 'several missed periods, needs a confirmed catch-up', "id"
  FROM renewable WHERE "currentPeriodEnd" + period < now() AT TIME ZONE 'UTC'

  UNION ALL
  SELECT 26, 'REVIEW', 'one period to bill at the next renewal job', "id"
  FROM renewable
  WHERE "currentPeriodEnd" < now() AT TIME ZONE 'UTC'
    AND "currentPeriodEnd" + period >= now() AT TIME ZONE 'UTC'

  UNION ALL
  SELECT 27, 'REVIEW', 'ended subscription, to expire at the next job', "id"
  FROM live
  WHERE "cancelAtPeriodEnd" AND "currentPeriodEnd" < now() AT TIME ZONE 'UTC'

  UNION ALL
  SELECT 28, 'REVIEW', 'past due without an overdue debt, to reactivate', l."id"
  FROM live l
  WHERE l."status" = 'PAST_DUE' AND l."id" NOT IN (SELECT "id" FROM replaced)
    AND NOT EXISTS (
      SELECT 1 FROM invoices i
      WHERE i."subscriptionId" = l."id" AND i.remaining > 0
        AND (i."status" = 'OVERDUE' OR
          (i."status" = 'ISSUED' AND i."dueAt" < now() AT TIME ZONE 'UTC'))
    )

  UNION ALL
  SELECT 29, 'REVIEW', 'invoice waiting for a regularization', i."id"
  FROM "Invoice" i WHERE i."id" IN (:pending_ids)

  -- Their next invoice waits until the settings or the customer are completed.
  -- Before the migrations the columns are missing, and so are the details.
  UNION ALL
  SELECT 30, 'REVIEW', 'company to complete before its next invoice', t."id"
  FROM "Tenant" t
  LEFT JOIN "TenantSettings" ts ON ts."tenantId" = t."id"
  WHERE t."id" IN (SELECT "tenantId" FROM renewable)
    AND (
      coalesce(to_jsonb(ts)->>'siren', '') = ''
      OR coalesce(to_jsonb(ts)->>'legalForm', '') = ''
      OR coalesce(to_jsonb(ts)->>'vatRegime', '') = ''
      OR coalesce(ts."addressLine1", '') = ''
      OR coalesce(ts."city", '') = ''
    )

  UNION ALL
  SELECT 31, 'REVIEW', 'customer to complete before their next invoice', c."id"
  FROM "Customer" c
  WHERE c."id" IN (SELECT "customerId" FROM renewable)
    AND (
      coalesce(to_jsonb(c)->>'addressLine1', '') = ''
      OR coalesce(to_jsonb(c)->>'city', '') = ''
      OR coalesce(to_jsonb(c)->>'country', '') = ''
    )

  UNION ALL
  SELECT 41, 'INFO', 'tenant that bills in several currencies', "tenantId"
  FROM "Invoice" GROUP BY "tenantId" HAVING count(DISTINCT "currency") > 1
)
SELECT
  coalesce(jsonb_agg(to_jsonb(result) ORDER BY "rank"), '[]') AS findings,
  coalesce(bool_or("severity" = 'BLOCKING'), false) AS is_blocked
FROM (
  SELECT
    "rank",
    "severity",
    "check",
    count(*) AS "count",
    string_agg("id"::text, ', ' ORDER BY "id")
      FILTER (WHERE "position" <= 10) AS "ids"
  FROM (
    SELECT *, row_number() OVER (PARTITION BY "rank" ORDER BY "id") AS "position"
    FROM found
  ) numbered
  GROUP BY "rank", "severity", "check"
) result
\gset

\echo '== Findings'
SELECT "severity", "check", "count", "ids" AS "first 10 ids"
FROM jsonb_to_recordset(:'findings')
  AS finding("rank" int, "severity" text, "check" text, "count" int, "ids" text)
ORDER BY "rank";

SELECT CASE :guard_triggers WHEN 0 THEN 'not installed'
  ELSE 'installed, ' || :guard_triggers || ' of 4 triggers' END AS guard_state
\gset
\echo '== Rollback guard:' :guard_state

ROLLBACK;

\if :is_blocked
  \echo 'RESULT: BLOCKED. Do not deploy before the BLOCKING findings are understood.'
  DO $$ BEGIN RAISE EXCEPTION 'blocking findings'; END $$;
\else
  \echo 'RESULT: nothing blocks the deploy. Decide on the REVIEW findings afterwards.'
\endif
