# Production Operations Runbook

This runbook covers the minimum operational checks for running RevenueOps in a deployed environment.

## Health And Readiness

RevenueOps exposes two public operational endpoints.

```http
GET /healthz
```

Use this endpoint for a lightweight process health check. It does not check external dependencies.

Expected response:

```json
{ "status": "ok" }
```

```http
GET /readyz
```

Use this endpoint for readiness checks. It verifies that the API can reach the database through Prisma.

Expected response when ready:

```json
{ "status": "ok", "database": "ok" }
```

If the database is unavailable, the endpoint returns `503` with a non-sensitive response.

## Required Production Environment

Set these variables in the backend hosting provider:

```env
NODE_ENV=production
DATABASE_URL=postgresql://...
JWT_SECRET=<long-random-secret>
CORS_ORIGIN=https://<frontend-domain>
FRONTEND_URL=https://<frontend-domain>
EMAIL_MODE=noop|resend
ENABLE_SWAGGER=false
```

For real email delivery with Resend:

```env
EMAIL_MODE=resend
RESEND_API_KEY=<resend-api-key>
EMAIL_FROM=RevenueOps <billing@your-domain.com>
EMAIL_REPLY_TO=support@your-domain.com
```

To be told about unexpected errors (see [Monitoring](#monitoring)):

```env
SENTRY_DSN=<sentry-dsn>
APP_VERSION=<deployed-commit>
```

For the online payments (see [online-payments.md](online-payments.md)):

```env
STRIPE_SECRET_KEY=<platform-secret-key>
STRIPE_WEBHOOK_SECRET=<signing-secret-of-the-connect-endpoint>
# To sell RevenueOps itself, see selling-revenueops.md
STRIPE_PLATFORM_WEBHOOK_SECRET=<signing-secret-of-the-account-endpoint>
# Only once real payments are decided
STRIPE_LIVE_MODE_ENABLED=false
```

For the electronic invoices, see [e-invoicing.md](e-invoicing.md): `EINVOICING_API_URL`, `EINVOICING_TOKEN_URL`, `EINVOICING_PLATFORM_NAME`, `EINVOICING_SECRET_KEY` and `EINVOICING_LIVE_MODE_ENABLED`. Keep a copy of the secret key out of the server: without it, every company has to give its credentials again.

For two-factor authentication, see [access-and-security.md](access-and-security.md): `TWO_FACTOR_SECRET_KEY`, 32 bytes in base64 (`openssl rand -base64 32`). Without it, it is not offered. Keep a copy of this key too, and never change it: the codes of every phone would be refused.

Production startup fails if:

- `DATABASE_URL` is missing
- `JWT_SECRET` is missing or still set to `dev-secret`
- `CORS_ORIGIN` is missing
- `EMAIL_MODE` is not `noop` or `resend`
- `EMAIL_MODE=resend` and `FRONTEND_URL` is missing
- `EMAIL_MODE=resend` and `RESEND_API_KEY` or `EMAIL_FROM` is missing
- `STRIPE_SECRET_KEY` is set without `STRIPE_WEBHOOK_SECRET`, or is a live key without `STRIPE_LIVE_MODE_ENABLED=true`
- `STRIPE_API_URL` is set: it is for the tests
- `EINVOICING_API_URL` is set without the three others, with a key that is not 32 bytes, or without https

## Sessions And Cookies

A sign in opens a session: a row that can be revoked, renewed by an `HttpOnly` cookie. The dashboard only keeps a 15-minute access token, in memory. A session ends after 7 days without use, and after 30 days in any case.

**The browser must see the dashboard and the API on the same site**, otherwise it refuses the cookie and each reload signs the user out. With the dashboard on `vercel.app` and the API on `onrender.com`, choose one:

- the dashboard serves the API under `/api`. In the dashboard, set `API_PROXY_URL=https://<api-domain>` and `NEXT_PUBLIC_API_BASE_URL=/api`, then build it again. In the API, add the new proxy to `TRUST_PROXY_HOPS`, and check that the limits still count each visitor
- both use the same domain, such as `app.example.com` and `api.example.com`

The limits on requests are counted in the memory of each API instance.

## Emails

An email is stored, sent, then retried after 1 minute, 5 minutes, 30 minutes, 2 hours and 12 hours. An address that the provider refuses is not retried. Its content is erased once sent or given up. The invoice page shows the status of its emails.

| `EMAIL_MODE` | Effect |
|---|---|
| `noop` | Nothing is sent. An admin receives the invitation links, to hand over. Password resets reach nobody |
| `file` | Development only: writes each email in `EMAIL_FILE_DIRECTORY` (`tmp/emails`) |
| `resend` | Sends with Resend. New accounts must verify their address before they invite people or email invoices |

With `resend`, the API retries by itself every 30 seconds. It only sends emails that somebody asked for. Sending with Resend was tested with a simulated provider, not with a real account. An address that bounces later is not reported yet.

## Monitoring

**Logs.** In production, each log line is a JSON object. Each request is logged once answered, refused ones included, with its status, its duration, the tenant and a request id. The query string is never logged. The id is returned in the `x-request-id` header: ask a user for it to find the matching lines.

**Errors.** With `SENTRY_DSN`, the errors that answer `500`, the items that fail in a billing job and the failures of the schedule are sent to Sentry. Only the error, its stack, the operation, the request id and the tenant id are sent: no user, header, cookie, body or address, and no database message, since it can quote a customer. Without `SENTRY_DSN`, nothing leaves the API.

**Alerts to create**, in tools outside this repository:

| Alert | Condition |
|---|---|
| The API is down | An external monitor calls `GET /readyz` every minute and fails 3 times in a row |
| A new error | Sentry rule: a new issue, or an issue that comes back |
| A billing job failed | Sentry rule: the `operation` tag is present |
| The database is almost full | Neon usage notification |

A schedule that never runs raises no error. `SELECT * FROM "JobSchedule"` gives its last time, and `/admin-jobs` in the dashboard the runs of a company.

## Migrations

The full procedure, with its checks and its rollback, is in [production-deployment.md](production-deployment.md).

Production deploys should apply migrations before starting the API:

```bash
npx prisma migrate deploy
npm run start:prod
```

Do not run development seeds against production data.

## Post-Deploy Check

After each deploy, verify:

```bash
curl https://<api-domain>/healthz
curl https://<api-domain>/readyz
```

Then verify from the frontend:

- login works
- dashboard loads
- tenant settings loads
- invoice PDF download works if invoice data exists

## Backups

Two independent copies are needed: the point-in-time restore of Neon, and a file kept somewhere else, which survives the loss of the Neon account.

```bash
DATABASE_URL=postgresql://... scripts/backup-database.sh <directory>
```

It only reads the database, and needs the direct connection string (not the `-pooler` one) and a `pg_dump` at least as recent as the server. The file holds personal data and password hashes: keep it encrypted, with a limited retention.

```bash
RESTORE_DATABASE_URL=postgresql://... scripts/restore-database.sh <file>
```

It refuses a database that already holds tables, and restores everything or nothing. Restore into a **new** database, run `DATABASE_URL=<the new one> scripts/check-production.sh <file>` on it, compare, and only then change `DATABASE_URL`.

A backup that was never restored proves nothing: restore one every quarter, and note how long it takes. This was tried locally (identical content), not on Neon.

## Neon Backup And Restore

For Neon-managed Postgres, use Neon point-in-time restore or branch restore from the Neon dashboard.

Recommended manual process before risky changes:

1. Confirm the latest automatic backup or create a protected branch/snapshot in Neon.
2. Record the current API commit SHA and migration state.
3. Deploy the change.
4. Verify `/readyz` and the main admin flows.

If restore is needed:

1. Restore the database from the Neon dashboard to the target point in time or branch.
2. Update `DATABASE_URL` if Neon provides a new restored branch connection string.
3. Redeploy or restart the backend service.
4. Run `GET /readyz` and verify core reads in the admin dashboard.

## Basic Rollback

If a deploy breaks the API but the database is still compatible:

1. Redeploy the previous working commit from the hosting provider. If it is older than the memberships (`e171885`), do not: it signs nobody in, on purpose. Follow [production-deployment.md](production-deployment.md#rollback).
2. Confirm `/healthz` and `/readyz`.
3. Check recent auth, dashboard, invoices, and payments flows.

If a migration caused the issue, do not manually edit production data first. Restore from Neon backup/branch, then redeploy a known-good commit. A backup also brings back the rights revoked and the companies closed since: apply them again before anybody signs in.

## Rollback Of The Suspensions

The migrations `20261225090000_add_suspended_status` and `20261225090100_add_subscription_suspensions` only add a status, a column, and two tables. They change no existing row, and an older version runs on the migrated database: do not revert them.

An older version is not safe on this database by itself, though:

- it cannot read a `SUSPENDED` subscription: `GET /subscriptions` fails with a `500`
- its jobs, run by hand or not, bill a free trial in progress at the full price
- its renewals move a billing day at the end of a month: 31 Oct, 30 Nov, then 30 Dec instead of 31 Dec

- it does not know the VAT, the credit notes, nor the partial payments: it bills a company without its VAT, voids an invoice without a credit note, and shows a balance without what was credited
- it does not know the quantities, the discounts, nor the changes of plan: it bills one unit at its full price, and forgets the change that waits for the renewal

The scripts of `prisma/rollback` solve the first point, and make the database refuse the wrong writes of the others.

| Script | Effect |
| --- | --- |
| `billing-guard-install.sql` | Adds triggers that refuse only the wrong writes: billing a trial or a suspended period, a wrong end of period, renewing or reactivating a suspended subscription, an invoice without the VAT, its quantity or its discount, a renewal without the change that waits for it, an invoice void without a credit note |
| `billing-guard-remove.sql` | Removes them |
| `suspended-subscriptions-down.sql` | `SUSPENDED` becomes `PAST_DUE`, which older versions do not bill. Refuses to run without the guard |
| `suspended-subscriptions-up.sql` | Restores the `SUSPENDED` status from the suspensions, which were kept |

To redeploy an older version, follow the steps of [production-deployment.md](production-deployment.md#rollback), which also decide who can sign in. For the billing alone:

1. Stop the API.
2. Run `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/rollback/billing-guard-install.sql`.
3. Run `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/rollback/suspended-subscriptions-down.sql`. It lists the suspended subscriptions.
4. Redeploy the older version.

If the older version was already redeployed, run both scripts at once: only what it billed before them has to be checked by hand.

While it runs:

- the database keeps the rule of one live subscription per customer and product: a second one gets a `409`, late subscriptions included. Subscriptions to several products are accepted
- its jobs can be run. They skip what the guard refuses, go on with the other subscriptions, and still count a skipped renewal as `updated`. A refused manual invoice gets a `409`
- a company that chose a VAT regime is not billed at all, and its partly settled invoices can no longer be paid: these requests fail with a `409` or a `500`
- the skipped periods are not lost: the current version bills them afterwards, through a catch-up if there are several
- it does not bill `PAST_DUE` subscriptions, and does not ask to confirm a replacement

To come back:

1. Redeploy the current version.
2. Run `suspended-subscriptions-up.sql`. It also lists what was changed by hand in the meantime.
3. Look at the action center for the replaced subscriptions and the catch-ups.
4. Run `billing-guard-remove.sql`, or keep the guard.

The guard changes nothing for the current version, whose e2e suite passes with it installed, except the few tests that void an invoice directly in the database, which it is meant to refuse. It can therefore be installed as soon as the migrations are applied, so that a rollback done in a hurry is already protected. Update it with each change of the billing rules, as for the quantities and the discounts.

The guard recognizes an older version by the invoices without a `snapshot`. It does not recognize one that writes the snapshot, but not the quantities: those are only on development branches.

## Subscriptions To Decide On

The migration `20261227120000_one_live_subscription_per_product` closes no subscription. `production-check.sql` lists, before it, those that it will mark (`replaced subscription, not billed until an admin decides`), and the action center shows them afterwards. Those that were still billed, a `PAST_DUE` one with another live subscription to the same product, stop being billed until an admin cancels or keeps them.

## Logging

The backend logs each HTTP request with:

- `requestId`
- `method`
- `url`
- `statusCode`
- `durationMs`

The response also includes `x-request-id`. Pass this id around when debugging incidents.

Request bodies are not logged.

## Monitoring Minimum

For a simple production/demo setup, configure external uptime monitoring against:

- `GET /healthz`
- `GET /readyz`

Recommended alerting:

- `/healthz` fails for more than 2 minutes
- `/readyz` fails for more than 2 minutes
- Render service restarts repeatedly
- Neon connection errors appear in backend logs

Sentry/OpenTelemetry/Prometheus are intentionally out of scope for the current minimal operations setup.
