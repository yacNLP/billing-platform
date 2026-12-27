# RevenueOps Platform

RevenueOps Platform is a B2B SaaS application for managing subscription lifecycles, billing workflows, payments, admin operations, and revenue analytics.

It covers customers, products, plans, subscriptions, invoices, payments, billing jobs, and business analytics in a secure multi-tenant architecture.

The project is built as a modular monolith: one backend application with clear domain modules, backed by PostgreSQL and exposed through a React admin dashboard.

## Product Scope

Implemented modules:

- Revocable sessions, email verification, invitations, five roles with granular permissions, two-factor authentication, several companies for one account
- Tenant-based data isolation
- Customers
- Products
- Plans
- Subscriptions
- Invoices
- Payments
- Billing jobs, run from the dashboard or on a schedule
- Invoice PDF and invoice email
- Audit logs
- Team management and tenant settings
- Revenue action center
- Analytics dashboard, with the MRR, churn, revenue and unpaid invoices over time
- Export of the accounting entries
- Admin frontend dashboard
- Offers, free trials and subscriptions to RevenueOps itself, with an internal administration

Each member has a role: administrator, billing, accountant, customer support, or read-only. See [access and security](backend/billing-service/docs/access-and-security.md). The customers of a company have their own portal: invoices, payments, subscriptions.

Main business flows:

- Create customers, products, and pricing plans
- Create subscriptions from customers and plans
- Generate and manage invoices
- Bill lines with their VAT, and correct an invoice with a credit note
- Record full, partial or failed payments, and refunds
- Mark invoices overdue and subscriptions past due
- Start subscriptions with a free trial
- Reactivate past due subscriptions once they are settled
- Confirm suspensions and resumptions, after a preview of their consequences
- Renew due subscriptions and expire the canceled ones
- Track revenue, MRR, overdue amounts, payment success rate, and subscriptions by plan

## Architecture

Backend:

- NestJS
- Prisma
- PostgreSQL
- JWT authentication
- Role-based access control
- Request-scoped tenant context
- Swagger / OpenAPI at `/docs`
- Jest + Supertest e2e tests

Frontend:

- Next.js
- React
- Redux Toolkit Query
- Admin dashboard with protected routes
- URL-driven listings, filters, and pagination

Infrastructure:

- Docker Compose for local PostgreSQL and API runtime
- Separate test database
- GitHub Actions CI for backend (lint, build, unit and e2e tests) and frontend (lint, build)

## Repository Structure

```text
backend/billing-service      NestJS RevenueOps API
frontend/admin-dashboard     Next.js admin dashboard
docker-compose.yml           Local PostgreSQL/API setup
```

## Quick Start

Start PostgreSQL and the backend API with Docker:

```bash
docker compose up --build
```

Docker applies migrations automatically. To log in to the admin dashboard, seed the development data once from `backend/billing-service`:

```bash
npm run db:seed:dev
```

The API is available at:

```text
http://localhost:3000
http://localhost:3000/docs
```

For local frontend development:

```bash
cd frontend/admin-dashboard
cp .env.example .env.local
npm install
npm run dev
```

Start the backend first. Since the backend uses port `3000`, Next.js will usually start the dashboard on:

```text
http://localhost:3001
```

If the frontend is started before the backend, Next.js may take port `3000`. In that case, stop it, start the backend, then restart the frontend.

## Local Backend Development

Node.js 24 is required (`.nvmrc`).

```bash
cd backend/billing-service
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev
npm run start:dev
```

Seed development data:

```bash
npm run db:seed:dev
```

For a clean development database, reset before seeding:

```bash
npx prisma migrate reset
npm run db:seed:dev
```

Use reset only in development or test environments. It deletes existing data.

## Quality Checks

Backend:

```bash
cd backend/billing-service
npm run lint
npm test
npm run test:e2e
```

Frontend:

```bash
cd frontend/admin-dashboard
npm run lint
npm run build
```

Recent smoke checks passed:

- Backend lint
- Backend e2e tests
- Frontend lint
- Frontend build
- Development seed

## Deployment

The current deployment target is:

- **Database**: Neon PostgreSQL
- **Backend**: Render Web Service
- **Frontend**: Vercel

Recommended backend production variables:

```env
NODE_ENV=production
DATABASE_URL=postgresql://...
JWT_SECRET=<long-random-secret>
CORS_ORIGIN=https://<frontend-domain>
FRONTEND_URL=https://<frontend-domain>
TRUST_PROXY_HOPS=<number-of-proxies>
```

The other variables, including the billing schedule, are described in the [backend README](backend/billing-service/README.md#production-deployment).

Recommended frontend production variable:

```env
NEXT_PUBLIC_API_BASE_URL=https://<backend-domain>
```

The backend production start command should apply migrations and then start the compiled API:

```bash
npx prisma migrate deploy && npm run start:prod
```

Do not run the development seed in production:

```bash
npm run db:seed:dev
```

The dev seed creates demo customers, products, plans, subscriptions, invoices, payments, and the local demo admin. Production should use a real admin created with:

```bash
ADMIN_EMAIL="admin@example.com" ADMIN_PASSWORD="<strong-password>" TENANT_NAME="RevenueOps" npm run db:create-admin
```

After deployment, verify:

```text
GET /healthz
GET /docs
Frontend login
Main dashboard navigation
```

## Admin Dashboard Pages

Current protected admin pages:

- `/dashboard`
- `/customers`
- `/products`
- `/plans`
- `/subscriptions`
- `/invoices`
- `/payments`
- `/revenue-actions`
- `/admin-jobs`
- `/team`
- `/audit-logs`
- `/settings`
- `/account`
- `/settings/plan`
- `/platform`, for the staff of RevenueOps
- `/`, `/pricing` and `/legal`, for the visitors

The dashboard is in French by default, with English available.

## Explicit Non-Goals For The Current Version

The current version does not include:

- Coupon codes that a customer enters
- Electronic invoicing with a real approved platform: only simulated so far, see [e-invoicing.md](backend/billing-service/docs/e-invoicing.md)
- The complete accounts of a company: only the entries of its sales and payments are exported, see [accounting.md](backend/billing-service/docs/accounting.md)
- Advanced revenue forecasting

Stripe was only tested against a simulator so far: see `docs/online-payments.md` and `docs/selling-revenueops.md` in the backend.

## Documentation

Backend documentation is available in:

```text
backend/billing-service/README.md
backend/billing-service/docs/
```

