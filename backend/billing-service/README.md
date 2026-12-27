# RevenueOps Backend

RevenueOps Backend is the backend API of the **RevenueOps Platform**.

It exposes a secure multi-tenant REST API for managing the core revenue lifecycle of a subscription business: customers, products, plans, subscriptions, invoices, payments, billing jobs, and analytics.

The service is built as a **modular monolith** with **NestJS**, **Prisma**, and **PostgreSQL**. It is intentionally kept as one deployable backend while preserving clear domain boundaries.

## Current Scope

Implemented backend domains:

- **auth** — sign in, revocable sessions, email verification, invitations, roles and permissions, two-factor authentication
- **account** — profile, password, email, sessions, second factor and companies of the signed in user
- **email** — templates, and an outbox that retries
- **tenant** — request-scoped tenant resolution and data isolation
- **customers** — customer CRUD, search, pagination
- **products** — product CRUD, active/inactive state, search, pagination
- **plans** — pricing plans, billing interval, soft delete, filters, pagination
- **subscriptions** — subscription creation, periods, cancellation, renewal logic
- **invoices** — lines, VAT, numbering, statuses, credit notes, refunds, stored PDF
- **payments** — full and partial payment recording, and cancellation
- **admin-jobs** — billing jobs, run by an admin or by the scheduler
- **analytics** — billing metrics, MRR estimation, revenue and overdue KPIs
- **common** — shared DTOs, transformers, logging, tenant utilities

## Main Business Rules

- A user belongs to one or several tenants, and each session works in one of them.
- All business data is scoped by `tenantId`.
- A customer can have only one live subscription (`ACTIVE`, `PAST_DUE`, or `SUSPENDED`) to each product.
- Creating a subscription creates the initial invoice for the current period.
- An invoice is `PAID` once its payments cover what was not credited.
- An issued invoice never changes: a credit note corrects it.
- Issued invoices past their due date can be marked `OVERDUE`.
- Subscriptions with unpaid overdue invoices can move to `PAST_DUE`, and return to `ACTIVE` once these invoices are settled. They are still billed.
- An admin confirms the suspension and the resumption of a subscription. A `SUSPENDED` one is not billed.
- Due subscriptions are renewed, and canceled ones expired, by the billing jobs.
- Invoice generation is idempotent for a subscription period.

## API Documentation

Swagger / OpenAPI is available in development when the API is running:

```text
http://localhost:3000/docs
```

In production, Swagger is disabled by default unless `ENABLE_SWAGGER=true` is explicitly configured.

The API is JSON-based and uses:

- Bearer JWT authentication
- DTO validation with `class-validator`
- Pagination for list endpoints
- Standard HTTP errors: `400`, `401`, `403`, `404`, `409`

## Environment Configuration

The service uses environment-specific files:

- `.env` — local development
- `.env.test` — e2e test database
- `.env.example` — committed template

Docker Compose defines its local development variables directly in `docker-compose.yml`, so no `.env.docker` file is required for a fresh clone.

Create a local env file:

```bash
cp .env.example .env
```

Main variables:

- `DATABASE_URL`
- `SHADOW_DATABASE_URL`
- `PORT`
- `NODE_ENV`
- `JWT_SECRET`
- `CORS_ORIGIN`

For deployed environments, set `JWT_SECRET` to a strong private value and set `CORS_ORIGIN` to the deployed frontend URL. Multiple origins can be comma-separated.

## Running With Docker

From the repository root:

```bash
docker compose up --build
```

This starts PostgreSQL, applies Prisma migrations, and starts the API.

API URLs:

```text
http://localhost:3000
http://localhost:3000/docs
```

## Running Locally Without Docker

Inside `backend/billing-service`:

```bash
npm install
npx prisma generate
npx prisma migrate dev
npm run start:dev
```

## Database Commands

Apply production-safe migrations:

```bash
npx prisma migrate deploy
```

Seed development data:

```bash
npm run db:seed:dev
```

Create a real admin user without demo data:

```bash
ADMIN_EMAIL="admin@example.com" ADMIN_PASSWORD="<strong-password>" TENANT_NAME="RevenueOps" npm run db:create-admin
```

Reset and reseed a local development database:

```bash
npx prisma migrate reset
npm run db:seed:dev
```

Use reset only in development or test environments. It deletes existing data.

Do not run `npm run db:seed:dev` against a production database. It creates demo billing data and the local demo admin.

## Production Deployment

The backend can be deployed as a Render Web Service.

Recommended Render settings:

```text
Root Directory: backend/billing-service
Runtime: Node
Build Command: npm ci --include=dev && npx prisma generate && npm run build
Start Command: npx prisma migrate deploy && npm run start:prod
```

Required production variables:

```env
NODE_ENV=production
DATABASE_URL=postgresql://...
JWT_SECRET=<long-random-secret>
CORS_ORIGIN=https://<frontend-domain>
FRONTEND_URL=https://<frontend-domain>
EMAIL_MODE=noop|resend
ENABLE_SWAGGER=false
TRUST_PROXY_HOPS=<number-of-proxies>
```

`TRUST_PROXY_HOPS` is the number of reverse proxies in front of the API. Login rate limits are per client IP: with `0`, the default, every client behind a proxy shares one limit. Set it to the real number of proxies, because a higher value lets clients forge their IP.

To run the billing jobs automatically, for all tenants:

```env
BILLING_JOBS_ENABLED=true
BILLING_JOBS_CRON=0 2 * * *
```

They are disabled by default. The cron expression is in UTC. The schedule runs inside the API process: the times missed while the host is asleep make one run when it wakes up. See `docs/automation.md`. A scheduled run never bills several missed periods of a subscription at once: an admin reviews a dry run and confirms the catch-up.

When `EMAIL_MODE=resend`, also configure:

```env
RESEND_API_KEY=<resend-api-key>
EMAIL_FROM=RevenueOps <billing@your-domain.com>
EMAIL_REPLY_TO=support@your-domain.com
```

`EMAIL_FROM` is the only sender address. The billing email of the tenant is used as the reply-to address.

`JWT_SECRET` must be a private random value. Do not use `dev-secret` in production.

`CORS_ORIGIN` must match the deployed frontend URL exactly, including `https://` and without a trailing slash. Multiple origins can be comma-separated.

Production deployment should run migrations only. Demo seeding is intentionally manual and development-only.

After deployment, verify:

```text
GET /healthz
GET /readyz
POST /auth/login with the production admin
```

Operational runbook: [`docs/operations.md`](docs/operations.md).

## Testing

End-to-end tests run against a dedicated PostgreSQL test database.

Start the test database from the repository root:

```bash
docker compose up -d postgres-test
```

Apply test migrations:

```bash
npm run db:test:deploy
```

Run e2e tests:

```bash
npm run test:e2e
```

Reset the test database:

```bash
npm run db:test:reset
```

Current e2e suites cover:

- customers
- products
- plans
- subscriptions
- invoices
- payments
- admin jobs
- analytics
- multi-tenant isolation

## Code Quality

Run lint:

```bash
npm run lint
```

Build the backend:

```bash
npm run build
```

The project uses:

- ESLint
- Prettier
- Prisma schema and migrations
- NestJS global `ValidationPipe`
- Jest and Supertest for e2e tests

## Security & Multi-Tenancy

Security is enforced through global guards:

- `JwtAuthGuard`
- `TenantGuard`
- `PermissionsGuard` and `AccessGuard`

Role policy:

- `ADMIN`, `BILLING`, `ACCOUNTANT`, `SUPPORT` and `USER` (read-only) each give a set of permissions, to which an admin can add some: see [docs/access-and-security.md](docs/access-and-security.md)
- the customers of a company have no account here, but a portal: see [docs/customer-portal.md](docs/customer-portal.md)

Tenant isolation is handled by:

- tenant-aware JWT payloads
- a database check of the user on every request, so that a role change, a removal or a password change applies immediately
- request-scoped `TenantContext`
- tenant-scoped Prisma queries in services
- e2e tests validating cross-tenant isolation

## Admin Jobs

The billing jobs are exposed under:

```text
POST /admin/jobs/mark-overdue-invoices
POST /admin/jobs/update-past-due-subscriptions
POST /admin/jobs/expire-ended-subscriptions
GET  /admin/jobs/renew-due-subscriptions/preview
POST /admin/jobs/renew-due-subscriptions
GET  /admin/jobs/generate-due-invoices/preview
POST /admin/jobs/generate-due-invoices
POST /admin/jobs/send-invoices
POST /admin/jobs/exchange-e-invoices
POST /admin/jobs/send-reminders
GET  /admin/jobs/runs
GET  /admin/jobs/runs/:id
```

They are restricted to `ADMIN` users and act on their tenant.

The scheduler runs the same jobs for every tenant when `BILLING_JOBS_ENABLED=true`. They go through a queue in the database, which is also their journal: see `docs/automation.md`. A subscription or a job that fails is logged and counted in `failed`, and does not stop the others. Every job is idempotent. The customers can pay online on the Stripe account of the company, once `STRIPE_SECRET_KEY` is set: see `docs/online-payments.md`. They can also have their own portal: see `docs/customer-portal.md`. Scheduled runs are audited without an actor, and only when they changed something or failed.

## Audit Logs

RevenueOps writes audit logs for important operator actions such as customer, catalog, subscription, invoice, payment, and admin job changes.

Audit logs can be read through:

```text
GET /audit-logs
```

This endpoint is restricted to `ADMIN` users and is scoped to the authenticated tenant.

Supported query parameters:

- `page`
- `pageSize` up to `100`
- `action`
- `entityType`
- `entityId`

Results are sorted by `createdAt` descending. The API response intentionally does not include `tenantId`.

## Analytics

The analytics endpoint exposes a tenant-scoped billing summary:

```text
GET /analytics/summary
```

Tracked metrics include:

- total customers
- active subscriptions
- past due and suspended subscriptions
- issued / paid / overdue invoices
- total paid revenue
- revenue this month
- total amount due
- overdue amount
- successful / failed payments
- payment success rate
- estimated MRR, and MRR of active, past due, and suspended subscriptions
- subscriptions by plan

## Frontend Integration

This backend is consumed by:

```text
frontend/admin-dashboard
```

The frontend provides protected admin pages for:

- dashboard
- customers
- products
- plans
- subscriptions
- invoices
- payments
- admin jobs

## Explicit Non-Goals For The Current Version

The backend does not currently implement:

- coupon codes that a customer enters
- electronic invoicing with a real approved platform (only simulated so far, see `docs/e-invoicing.md`)
- automatic refunds: a refund is recorded, the money is given back outside
- the complete accounts of a company: only the entries of its sales and payments are exported, see `docs/accounting.md`
- advanced revenue forecasting

## Documentation

More backend documentation is available in:

```text
docs/
```

