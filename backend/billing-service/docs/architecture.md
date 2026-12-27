# Architecture — RevenueOps Backend

RevenueOps Backend is the backend API of RevenueOps Platform.

It is implemented as a **modular monolith**: one NestJS application, split into clear business modules, backed by PostgreSQL through Prisma.

## High-Level Flow

```text
Admin Dashboard / API Client
        |
        v
NestJS Controllers
        |
        v
Global Guards
JWT -> Tenant -> Roles
        |
        v
DTO Validation
        |
        v
Domain Services
        |
        v
Prisma ORM
        |
        v
PostgreSQL
```

## Why Modular Monolith

The project intentionally avoids microservices at this stage.

Reasons:

- simpler local development
- simpler deployment
- easier transactions across billing entities
- lower operational complexity
- still allows clean domain boundaries

Future extraction remains possible for domains such as payments, analytics, notifications, or billing orchestration if the product grows.

## Modules

Current backend modules:

- `auth` — login, JWT strategy, role model, public routes
- `common/tenant` — request-scoped tenant resolution
- `customers` — customer CRUD and search
- `products` — product catalog
- `plans` — pricing plans and billing cadence
- `subscriptions` — recurring commercial relationship and lifecycle
- `invoices` — financial documents and statuses
- `payments` — payment records and invoice settlement
- `admin-jobs` — billing jobs (endpoints and scheduler)
- `analytics` — tenant-scoped billing metrics
- `portal` — what the customers of a company see and do, with their own sessions
- `accounting` — balanced entries of a period, for the accountant
- `common` — shared DTOs, transformers, interceptors, utilities
- `prisma` — Prisma service and database access

Each business module typically contains:

- controller
- service
- DTOs
- e2e tests
- Prisma-backed persistence

## Multi-Tenancy

The system uses logical multi-tenancy in a shared PostgreSQL database.

Core approach:

- users belong to one tenant
- JWT payload contains `tenantId`
- `TenantGuard` attaches tenant context to the request
- `TenantContext` exposes tenantId to services
- services add tenant filters to Prisma queries
- schema constraints use tenant-scoped uniqueness where needed

Tenant isolation is validated by dedicated e2e tests.

## Authentication And Authorization

Authentication:

- JWT-based
- stateless access tokens
- global `JwtAuthGuard`
- public login route

Authorization:

- a membership links a user to a company, with a role and added permissions
- global `PermissionsGuard`: a route says what it needs with `@Requires('invoices.manage')`. A route without it is open to every member
- global `AccessGuard`: owner, staff, support visit, read-only workspace, second factor
- see [access-and-security.md](access-and-security.md)

Tenant resolution:

- global `TenantGuard`
- request-scoped tenant context
- the session is bound to one company: the token of another one is refused, and the membership is read again at each request

## Validation

Validation is handled globally with NestJS `ValidationPipe`:

- `whitelist: true`
- `forbidNonWhitelisted: true`
- `transform: true`

DTOs use `class-validator` and `class-transformer` to validate and normalize input.

## Data Model And Persistence

Prisma is used as the data access layer.

Design decisions:

- PostgreSQL as primary database
- schema-driven modeling
- migrations managed by Prisma
- monetary values stored in minor units
- tenant-scoped entities include `tenantId`
- plans use soft delete
- most other entities preserve financial history through domain rules rather than hard deletion

## Billing Orchestration

Billing orchestration is exposed through the billing jobs:

- mark overdue invoices
- update past due subscriptions
- generate due invoices
- expire ended subscriptions
- renew due subscriptions
- send the new invoices and the reminders

These jobs are ADMIN-only and return a summary:

```ts
{
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
}
```

They are queued in `JobRun` by an admin or by `BillingSchedulerService`, and `JobRunnerService` runs them inside the API process, outside the HTTP requests. For each run it creates a Nest request context that carries the tenant id, so the services keep the tenant scoping they have for HTTP requests. The last job records the MRR of the day in `MrrSnapshot`, by currency: a past MRR cannot be computed again. See `docs/automation.md`.

The previews and the jobs read the invoices of 1,000 subscriptions at a time, and only lock those that have something to bill.

### Concurrency

- status changes are conditional updates (`updateMany` on the expected status), so that of two concurrent operations only one applies
- "check, then write" operations take a lock on the tenant row (`lockTenant`): invoice numbering, last admin check, sample data loading
- each renewed period is one transaction: the period moves and its invoice is created, or neither
- an audit entry is written in the transaction of the change it describes (`auditLogs.recordIn`): neither exists without the other. Only the sent emails and the job runs are recorded afterwards

## Analytics

Analytics is computed from tenant-scoped billing data.

The service aggregates:

- customers
- subscriptions
- invoices
- payments
- MRR estimate
- revenue
- overdue exposure
- subscriptions by plan

## Error Semantics

The API uses standard HTTP errors:

- `400` — invalid input or invalid business request
- `401` — missing or invalid auth
- `403` — insufficient role or tenant missing
- `404` — resource not found
- `409` — unique constraint or business conflict

## Delivery Model

Local delivery:

- Docker Compose for PostgreSQL and API runtime
- separate PostgreSQL test database
- Prisma migrations
- dev seed script

CI:

- GitHub Actions for backend install, Prisma generation, migrations, build, and e2e tests

The dashboard is checked too: lint, build, and Playwright tests against a real API.
