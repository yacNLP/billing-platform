# Admin Dashboard

This is the frontend admin application for **RevenueOps Platform**.

It is not a customer-facing billing portal. It is an internal dashboard used by an admin to manage the billing lifecycle: customers, products, plans, subscriptions, invoices, payments, billing jobs, and analytics.

The frontend is built with **Next.js**, **React**, **Redux Toolkit**, and **RTK Query**. The application follows production-oriented frontend practices: authenticated API calls, paginated resources, URL-driven filters, and predictable cache refresh after mutations, while keeping the codebase readable and maintainable.

`ADMIN` users manage the workspace. `USER` accounts see the same data without the actions. There is no customer portal yet for users to view their own subscriptions, invoices, or payments.

## Current Scope

The dashboard currently contains:

- **Dashboard** — billing analytics and revenue metrics
- **Reports** — MRR, retention, revenue and unpaid invoices over time
- **Accounting** — entries of a period, for the accountant
- **Customers** — paginated customer list, search, create/edit/delete flows
- **Products** — paginated product list, readable labels, create/edit/delete flows
- **Plans** — paginated plan list, product labels, create/edit/delete flows
- **Subscriptions** — filters, pagination, readable customer and plan labels, suspension, resumption, history
- **Invoices** — filters, pagination, readable customer/subscription context, status actions
- **Payments** — filters, pagination, readable invoice/customer context
- **Action Center** — overdue invoices, failed payments, and the subscriptions and invoices that need a decision
- **Admin Jobs** — billing jobs triggered by an admin
- **Team**, **Audit Logs**, **Settings** — workspace administration
- **My account** — profile, password, email, open sessions
- **Auth** — sign in, email verification, invitations, protected private routes

The dashboard focuses on the core billing administration workflows needed to demonstrate a realistic SaaS backoffice: lifecycle management, operational actions, and billing analytics.

## Running Locally

From `frontend/admin-dashboard`:

```bash
npm install
npm run dev
```

The app runs on:

```text
http://localhost:3001
```

Start the backend first. Next.js uses port `3000` by default, so it will usually move the dashboard to `3001` only when the backend is already using `3000`.

The backend API is expected on:

```text
http://localhost:3000
```

If needed, create a local env file:

```bash
cp .env.example .env.local
```

Main variable:

```text
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000
```

## Backend Required

This dashboard depends on the `billing-service` backend. Start the backend first, and make sure the development seed has been run at least once before testing the dashboard.

From `backend/billing-service`:

```bash
npm install
npm run db:seed:dev
npm run start:dev
```

You do not need to reseed every time you start the frontend. Reseed when you want to restore predictable local demo data.

Without the seed, the API can run, but the demo admin login below will not exist yet.

## Login

With the development seed, the admin user is:

```text
email: admin@acme.com
password: password123
```

The login endpoint returns a short-lived JWT, kept in memory, and an `HttpOnly` session cookie that renews it. The JWT is sent on API calls with:

```text
Authorization: Bearer <token>
```

If the dashboard suddenly shows API errors after reseeding or restarting things, the first simple fix is to log out and log in again.

## Production Deployment

The dashboard can be deployed on Vercel.

Recommended Vercel settings:

```text
Root Directory: frontend/admin-dashboard
Framework Preset: Next.js
Install Command: npm ci
Build Command: npm run build
Output Directory: leave empty
```

Required production variables. The dashboard serves the API under `/api`, because browsers refuse the session cookie of another site:

```env
API_PROXY_URL=https://<backend-domain>
NEXT_PUBLIC_API_BASE_URL=/api
```

After the frontend URL is known, update the backend `CORS_ORIGIN` with the exact Vercel URL:

```env
CORS_ORIGIN=https://<frontend-domain>
```

Use `https://` and do not add a trailing slash.

The production dashboard should use a real admin created by the backend `db:create-admin` script. Do not use the development seed credentials in production.

## Project Structure

The useful folders are:

```text
src/app
src/features
src/components
src/lib
src/store
```

`src/app` contains the Next.js routes.

The private admin pages are under:

```text
src/app/(private)
```

`src/features` contains business modules. Each feature owns its API file, types, and UI components.

Examples:

```text
src/features/invoices
src/features/payments
src/features/subscriptions
```

`src/components/admin` contains small shared admin UI components:

- `PageHeader`
- `StatePanel`
- `PaginationControls`

These are deliberately small. We use them to remove obvious duplication, but we are not trying to build a full design system yet.

`src/lib` contains small helpers:

- `formatters.ts` for dates and money
- `query-params.ts` for parsing URL values
- `pagination.ts` for shared pagination defaults
- `env.ts` for frontend environment variables

## API Layer

The frontend uses RTK Query.

The base API lives in:

```text
src/store/api/base-api.ts
```

That file centralizes:

- the backend base URL
- the JWT `Authorization` header
- the shared RTK Query API instance

Each feature extends this base API.

For example, payments defines its own endpoints in:

```text
src/features/payments/payments-api.ts
```

This keeps the code readable: the payments page does not need to know how auth headers are added, and the global API config does not need to know every payments detail.

## URL As Source Of Truth

For list pages, the URL query string is the source of truth.

That means filters and pagination live in the URL:

```text
/invoices?status=OVERDUE&page=1&pageSize=10
/payments?invoiceId=1&status=SUCCESS&page=1&pageSize=10
```

This is useful because:

- refresh keeps the same filters
- copy/paste keeps the same view
- browser back/next works naturally
- the UI does not hide important state inside React only

The pattern is simple:

1. Read `searchParams`.
2. Parse values safely.
3. Build query params for RTK Query.
4. When a filter changes, update the URL.
5. When filters change, reset `page` to `1`.

Numeric values from the URL are parsed with:

```text
parsePositiveInteger()
```

If a value is missing or invalid, we ignore it instead of crashing the page.

## Pagination Pattern

List endpoints return paginated responses from the backend.

The frontend expects a shape like:

```ts
{
  data: Item[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
```

The list page renders the rows, then passes pagination info to:

```text
PaginationControls
```

That component only knows how to display:

- current page
- total pages
- number of displayed results
- Previous button
- Next button

It does not know about invoices, customers, or payments. That is intentional.

## Loading, Error, Empty States

Most list pages use:

```text
StatePanel
```

It gives us a consistent way to show:

- loading
- error
- empty list

The important idea is not the component itself. The important idea is to avoid writing a slightly different loading/error block on every page.

## Cache Refresh

RTK Query caches API responses.

When a mutation changes billing data, the related cached data must be invalidated. Otherwise the UI can stay visually stale until a manual refresh.

Example:

- a payment also changes its invoice, its subscription, the analytics and the action center
- so every billing mutation invalidates `BILLING_TAGS`, defined in `src/store/api/base-api.ts`

This is why some mutations invalidate several tags. It is not random. It reflects the business impact of the action.

As a rule:

- creating or editing customers should refresh customers and sometimes analytics
- billing mutations (subscriptions, invoices, payments, admin jobs) should use `BILLING_TAGS`

This is one of the easiest places to create subtle UI bugs, so keep it explicit.

## Languages

The dashboard is in French by default, and in English for the accounts that choose it. The public pages have a button to switch, kept in the `locale` cookie, which the server reads to render the page in the right language. Once signed in, the language of the account wins.

Components are written in English and ask for their translation:

```tsx
const { formatDate, formatMoney, t } = useI18n();

t("Next renewal on {date}.", { date: formatDate(date) });
t("{count} customer|{count} customers", { count });
```

The English text is the key, and `src/i18n/fr.ts` holds the French. A text without its translation does not compile. The API answers in English: `src/i18n/api-messages.ts` translates its messages, and `tests/e2e/i18n.spec.ts` fails when the API can answer a message without a translation. A message that is not known is shown in English, never hidden.

## Accessibility And Small Screens

- Forms open in `AdminDrawer`, which keeps the keyboard focus inside and gives it back when it closes.
- `tests/e2e/mobile.spec.ts` checks that no page is wider than a phone.
- Text on a light background uses `text-slate-600` or darker, which is readable enough for WCAG AA.

## Readable Labels

The dashboard tries not to show raw IDs when a human-readable label is available.

For example:

- plans display product name/code instead of only `productId`
- subscriptions display customer and plan labels
- invoices display invoice numbers and customer context
- payments display invoice numbers instead of only `invoiceId`

IDs are still useful internally and in URLs, but the UI should help an admin understand the data without opening the database.

## Admin Jobs

The Admin Jobs page runs the backend billing jobs:

```text
mark-overdue-invoices
update-past-due-subscriptions
expire-ended-subscriptions
renew-due-subscriptions
generate-due-invoices
send-invoices
send-reminders
```

The renewal job starts with a dry run, which an admin confirms. The backend can also run these jobs on a schedule. See the backend README.

The API puts the job in a queue and answers a run, which the page follows until it ends. The journal keeps the last runs, with their errors. The summary of a run is:

```ts
{
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
}
```

The same action also refreshes the related RTK Query cache so pages like invoices, subscriptions, and analytics do not require a manual browser refresh.

## Common Local Issues

If the UI shows an error but the build passes, check the backend first.

Useful checks:

```bash
curl http://localhost:3000/healthz
```

When the API answers `401`, the dashboard renews its token once. If that is refused, the session ends and the UI returns to the sign in page.

If the frontend expects new fields but the backend returns an old response shape, the backend is probably running from an old build. This can happen when starting from `dist`.

In that case, from `backend/billing-service`:

```bash
npm run build
npm run start:dev
```

For local development, prefer `start:dev` because it runs the current source code in watch mode.

## Quality Checks

Run lint:

```bash
npm run lint
```

Build the frontend:

```bash
npm run build
```

Run the browser smoke test:

```bash
npx playwright install chromium
npm run test:e2e
```

The tests expect the backend to be running on `http://localhost:3000` (`E2E_API_URL`) with development seed data available. The API must run with `EMAIL_MODE=file`, so that the tests can open the links of the emails. They use the seeded users to sign in, and create their own workspace for everything else. They run in English, with the cookie of `tests/e2e/english.json`; `i18n.spec.ts` covers French.

CI runs them in the `browser` job against a new database, the built API, and the built dashboard.

Before considering the frontend stable, also make sure the backend is running and manually check the main pages:

```text
/dashboard
/customers
/products
/plans
/subscriptions
/invoices
/payments
/admin-jobs
```

## Current Design Approach

The UI prioritizes clarity, predictable workflows, and reliable billing operations. Visual polish can be improved over time without changing the billing logic underneath.

The next useful UI improvements would be:

- better dashboard layout and hierarchy
- clearer empty states
- richer selects for invoices/subscriptions
- more helpful error messages from API responses
- better confirmation flows for destructive actions

Those are good next steps, but they should not come before keeping the billing logic and cache behavior reliable.
