# Testing Strategy — RevenueOps Backend

The backend test strategy is centered on end-to-end tests because most value in this project comes from validating real billing flows, tenant isolation, guards, database constraints, and Prisma transactions together.

## Primary Test Type

E2E tests:

- boot a real NestJS application
- use real controllers, guards, services, and pipes
- run against a dedicated PostgreSQL test database
- execute real HTTP requests through Supertest
- apply Prisma migrations before the suite

This is intentional. Billing bugs often happen at integration boundaries: auth, tenant scoping, transactions, status transitions, and unique constraints.

## Current E2E Coverage

The suites are in `test/e2e`, one file per module, plus:

- `multi-tenant-isolation.e2e-spec.ts` — cross-tenant access
- `billing-lifecycle.e2e-spec.ts` — recovery, expiration, catch-up renewals, payment terms, trials
- `subscription-suspension.e2e-spec.ts` — suspension, resumption, regularization, concurrency
- `subscription-changes.e2e-spec.ts` — plan, quantity, proration, discounts, scheduled changes, concurrency
- `billing-preview.e2e-spec.ts` — dry runs write nothing, and a confirmation is refused once the data changed, even during the run
- `financial-consistency.e2e-spec.ts` — billed = collected + due, through payments, voids, and external refunds
- `production-check.e2e-spec.ts` — the check of a release, run by `psql` on databases of its own: valid data written by the application, deliberate anomalies, and the older schemas. Needs `psql` and `pg_dump`
- `older-version-access.e2e-spec.ts` — who an older version lets in after a rollback, with its own queries
- `billing-guard.e2e-spec.ts` — the database guard of `prisma/rollback`, against the writes of an older version
- `billing-scheduler.e2e-spec.ts` — queue, schedule, retries and journal of the jobs, across tenants
- `customer-portal.e2e-spec.ts` — links, sessions, isolation between customers and companies, payment method, cancellation
- `data-portability.e2e-spec.ts` — customer import, exports, anonymization, closing a workspace
- `automatic-emails.e2e-spec.ts` — automatic invoices and reminders
- `data-integrity.e2e-spec.ts` — concurrent writes, invalid input, session revocation

## What The Tests Validate

The e2e suite validates:

- JWT authentication
- what each role and each added permission opens, route by route
- two-factor authentication, several companies for one account
- tenant isolation
- DTO validation
- pagination and filtering
- customer/product/plan CRUD
- plan soft delete
- subscription creation and cancellation
- one active subscription per customer
- initial invoice creation
- invoice paid / void / overdue actions
- anti-overlap invoice generation
- payment success and failure flows
- admin jobs summaries and idempotence
- analytics summary metrics

## Test Database

Tests use a separate PostgreSQL database configured through `.env.test`.

Start it from the repository root:

```bash
docker compose up -d postgres-test
```

Apply migrations:

```bash
npm run db:test:deploy
```

Run tests:

```bash
npm run test:e2e
```

Reset the test database:

```bash
npm run db:test:reset
```

## CI

The repository includes a GitHub Actions workflow for the backend and the frontend.

The CI pipeline currently runs:

- dependency install
- Prisma client generation
- migrations
- backend lint and build
- backend unit and e2e tests
- frontend lint and build

- browser tests of the dashboard, in a separate job

The `browser` job creates its own PostgreSQL database, applies the migrations and the development seed, then starts the built API and the built dashboard. Nothing is shared with another job or environment, tests are not retried, and a failure keeps the Playwright report and the API log. The tests are described in the dashboard README.

## Unit Tests

The project prioritizes e2e tests over isolated unit tests. `npm test` runs the unit tests.

More unit tests may be added for:

- pure date calculation helpers
- billing interval calculations
- analytics calculations
- complex renewal edge cases

## Testing Principles

- Prefer realistic behavior over mocks.
- Test business rules at API level.
- Keep tenant isolation explicit.
- Cover idempotent jobs and financial state transitions.
- Use database-backed tests for constraints and transactional flows.
