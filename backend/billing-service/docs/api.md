# API — RevenueOps Backend

The RevenueOps Backend exposes a REST JSON API for RevenueOps Platform.

Swagger / OpenAPI is available at:

```text
/docs
```

## Conventions

- JSON request and response bodies
- ISO 8601 dates
- monetary amounts in minor units
- Bearer JWT authentication
- tenantId derived from the authenticated user
- each operation needs a permission, which the role of the user gives: see [access-and-security.md](access-and-security.md)

Authorization header:

```text
Authorization: Bearer <JWT>
```

## Pagination

List endpoints return a paginated response:

```ts
type Paginated<T> = {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
```

Common query params:

- `page`
- `pageSize` up to `100`

Some modules also support search, filters, and sorting. Every list has a stable order: a record appears on one page only.

The `status` of invoices and subscriptions accepts several values: `status=ISSUED,OVERDUE`.

Lists and details hold the names of the records they refer to: `customer`, `plan` and its `product`, `subscription`, `invoice`. No other request is needed to show them.

## Errors

The API uses standard HTTP semantics:

- `400` — validation or invalid business request
- `401` — unauthenticated
- `403` — the role does not allow it, or a second factor has to be turned on first
- `409` — conflict with existing data or with a concurrent operation
- `404` — resource not found

## Auth

```text
POST /auth/login
```

Returns a JWT access token used by the admin dashboard.

## Customers

```text
GET    /customers
GET    /customers/:id
GET    /customers/:id/summary
GET    /customers/:id/emails
POST   /customers
PATCH  /customers/:id
DELETE /customers/:id
```

List filters:

- `search`
- `sortBy`
- `order`
- `page`
- `pageSize`

Rules:

- email is unique per tenant
- the summary counts all the subscriptions and invoices of the customer, and gives what is paid, due, overdue and to refund in each currency
- the legal identity, address, `vatTreatment` and `locale` are optional. They are copied on each invoice when it is issued
- write operations are ADMIN-only

## Products

```text
GET    /products
GET    /products/:id
POST   /products
PATCH  /products/:id
DELETE /products/:id
```

List filters:

- `q`
- `isActive`
- `sortBy`
- `order`
- `page`
- `pageSize`

Rules:

- products can be active or inactive
- delete can be blocked by plan references
- write operations are ADMIN-only

## Plans

```text
GET    /plans
GET    /plans/:id
POST   /plans
PATCH  /plans/:id
DELETE /plans/:id
```

List filters:

- `search`
- `active`
- `productId`
- `currency`
- `sort`
- `order`
- `page`
- `pageSize`

Rules:

- plan code is unique per tenant
- plan belongs to a product from the same tenant
- `productId` is immutable
- a new plan is in the currency of the tenant settings. That currency cannot change while a plan uses another one
- plans use soft delete
- write operations are ADMIN-only

Supported intervals:

- `DAY`
- `WEEK`
- `MONTH`
- `YEAR`

## Subscriptions

```text
GET   /subscriptions
GET   /subscriptions/replacement-preview?customerId=&productId=
GET   /subscriptions/:id
GET   /subscriptions/:id/history
GET   /subscriptions/:id/suspension-preview?effectiveAt=
GET   /subscriptions/:id/resumption-preview?effectiveAt=
POST  /subscriptions
PATCH /subscriptions/:id/suspend
PATCH /subscriptions/:id/resume
PATCH /subscriptions/:id/cancel
PATCH /subscriptions/:id/undo-cancellation
PATCH /subscriptions/:id/keep
GET   /subscriptions/:id/changes
GET   /subscriptions/:id/changes/preview?when=&planId=&quantity=
POST  /subscriptions/:id/changes
DELETE /subscriptions/:id/changes/waiting
PUT   /subscriptions/:id/discount
DELETE /subscriptions/:id/discount
```

List filters:

- `status`
- `search`: customer, plan, or `#number`
- `customerId`
- `planId`
- `page`
- `pageSize`

Statuses:

- `ACTIVE`
- `CANCELED`
- `EXPIRED`
- `PAST_DUE`
- `SUSPENDED`

Rules:

- one customer can have one live subscription (`ACTIVE`, `PAST_DUE`, or `SUSPENDED`) to each product
- creating a subscription creates an initial invoice, unless it has a trial or starts later
- subscription snapshots plan price and billing cadence. `amountSnapshot` is the price of one unit; `price` and `nextPrice` give what the current and the next periods cost, with the `quantity` and the discount
- a change of plan or quantity needs the `confirmation` of its preview. See [billing-lifecycle.md](billing-lifecycle.md#12-change-of-plan-quantity-and-discounts)
- cancellation can be immediate or scheduled at period end. A scheduled one can be undone until the period is over
- suspending, resuming, or replacing a subscription needs the `confirmation` of its preview, and answers `409` if the consequences changed. See [billing-lifecycle.md](billing-lifecycle.md#11-suspension-and-resumption)
- write operations and previews are ADMIN-only
- reads include `isReplaced`: `true` for a live subscription of older data that waits for a decision. It is not renewed, billed, or resumed until it is canceled or kept. `keep` answers `409` while another subscription to the same product is live
- reads include `isUpcoming`: `true` until the start date

## Invoices

```text
GET   /invoices
GET   /invoices/:id
POST  /invoices
PATCH /invoices/:id/paid
PATCH /invoices/:id/void
PATCH /invoices/:id/overdue
GET   /invoices/:id/pdf
POST  /invoices/:id/credit-notes/preview
POST  /invoices/:id/credit-notes
GET   /invoices/:id/credit-notes/:creditNoteId/pdf
POST  /invoices/:id/refunds
PATCH /invoices/:id/refunds/:refundId/cancel
GET   /invoices/:id/regularizations
PATCH /invoices/:id/regularization
```

List filters:

- `status`
- `search`: invoice number or customer
- `customerId`
- `subscriptionId`
- `page`
- `pageSize`

Statuses:

- `ISSUED`
- `PAID`
- `VOID`
- `OVERDUE`

Rules:

- invoice numbers are tenant-scoped
- overlapping invoices for the same subscription period are rejected
- paid and void invoices are not modified by overdue jobs
- a manual invoice takes `lines` (`description`, `quantity`, `unitAmount` without VAT, `discountAmount` for the whole line, `vatRate` in basis points), or `amountDue` when the company is exempted from the VAT
- `422` with `missing` when a mandatory detail of the company or of the customer lacks. `GET /invoices/requirements?customerId=` tells it beforehand. See [invoicing.md](invoicing.md#mandatory-details)
- `subscriptionId` and `subscription` are null on a one-off invoice, which is prepared in `/invoice-drafts` (`GET`, `POST`, `PUT :id`, `DELETE :id?version=`, `GET :id/pdf`, `POST :id/issue`), for `invoices.manage`. See [invoicing.md](invoicing.md#one-off-invoices)
- an issued invoice never changes. `void` creates a full credit note, and is refused once something was paid (`409`): use a credit note, then a refund
- `amountDue` is the total with VAT. The balance is `amountDue - amountCredited - amountPaid`; when negative, that money is to give back
- `amountPaid` is less the refunds, including those asked online and not confirmed yet (`onlineStatus: PENDING`), whose money is reserved. The analytics and the accounting entries only count the confirmed ones
- a credit note without `lines` nor `amount` is for all that is left. A refund cannot exceed what was paid in excess
- `remainingAfter`, on payments, credit notes and refunds, is the balance that the caller expects afterwards, 0 by default. Absent and wrong: `400`. Sent and wrong: `409`, because something changed in the meantime. The same request sent twice is therefore recorded once
- write operations are ADMIN-only

### Look Of The Documents

```text
GET    /tenant-settings/document-look
PUT    /tenant-settings/document-look
GET    /tenant-settings/document-look/logo
PUT    /tenant-settings/document-look/logo
DELETE /tenant-settings/document-look/logo
POST   /tenant-settings/document-look/preview
```

- `accentColor` (`#1d4ed8`, `null` for black), `paymentTermsText` (500 characters) and `documentNote` (1000): an absent field does not change
- the logo is sent as `multipart/form-data`, in the field `file`: PNG or JPEG, 512 KB (`413` above). It is read back by the members of the company only
- the preview answers a PDF, with the settings and the fields of the body on top of them, in the `locale` of the body. It writes nothing
- everybody in the company reads, `settings.manage` changes and previews. See [invoicing.md](invoicing.md#look-of-the-documents)

### Numbering

- `GET /numbering`: the format, the last and the next number of the invoices and of the credit notes, and the history of the choices
- `POST /numbering/preview`: `kind` (`INVOICE` or `CREDIT_NOTE`), `prefix`, `hasYear`, `digits`, `startNumber`. Writes nothing. Gives the next numbers, whether a reason is needed, and a `confirmation`
- `PUT /numbering`: the same, with the `confirmation`, and a `reason` once the current series is used. `409` when the consequences changed since the preview, when the prefix is too close to a used one, or for a second change in the year

Changes need `settings.manage`. See [invoicing.md](invoicing.md#numbering).

## Payments

```text
GET  /payments
GET  /payments/:id
POST /payments
PATCH /payments/:id/cancel
```

List filters:

- `status`
- `search`: invoice number, customer, or provider reference
- `invoiceId`
- `customerId`
- `page`
- `pageSize`

Statuses:

- `SUCCESS`
- `FAILED`

Rules:

- payment currency must match invoice currency
- `paidAt` cannot be in the future
- the amount may differ from the balance when `remainingAfter` says so: partial payment, or overpayment
- an invoice is `PAID` once nothing is left to pay
- a canceled payment stays in the history with its reason, and its invoice is due again
- failed payment is recorded without paying the invoice
- provider fields are metadata only
- create is ADMIN-only

## Automatic tasks

```text
POST /admin/jobs/mark-overdue-invoices
POST /admin/jobs/update-past-due-subscriptions
GET  /admin/jobs/generate-due-invoices/preview
POST /admin/jobs/generate-due-invoices
POST /admin/jobs/expire-ended-subscriptions
GET  /admin/jobs/renew-due-subscriptions/preview
POST /admin/jobs/renew-due-subscriptions
POST /admin/jobs/send-invoices
POST /admin/jobs/exchange-e-invoices
POST /admin/jobs/send-reminders
GET  /admin/jobs/runs?job=&status=&page=&pageSize=
GET  /admin/jobs/runs/:id
```

All admin jobs are ADMIN-only.

They return:

```ts
type JobRun = {
  id: number;
  job: string;
  trigger: 'MANUAL' | 'SCHEDULE';
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  requestedByUserId: number | null;
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};
```

A run that takes more than 10 seconds is answered before its end, with the status `QUEUED` or `RUNNING`. It goes on, and `GET /admin/jobs/runs/:id` gives its result. See `docs/automation.md`.

Run them in this order: the renewal reports a subscription whose current period is not billed as failed, instead of skipping that period.

The previews are dry runs. The renewal job bills several missed periods of a subscription only with `{ "catchUpConfirmation": "..." }`, the `confirmation` of its preview. It answers `409` if anything changed since, and skips a subscription that changes during the run.

The same jobs can run on a schedule. See the backend README.

## Texts Of The Emails

| Route | Use |
| --- | --- |
| `GET /email-wordings` | the values that can be inserted, and for each `kind` (`invoice`, `reminder_before_due`, `reminder_after_due`, `signature`) and `locale` (`fr`, `en`) the text in use, `isCustom`, and the default one |
| `PUT /email-wordings/:kind/:locale` | `subject` (not for the signature) and `text`. `400` with the reason: unknown value, link, invisible character, subject on two lines |
| `DELETE /email-wordings/:kind/:locale` | back to the default text |
| `POST /email-wordings/:kind/:locale/preview` | the same body, answered with `subject`, `text` and `html`. Saves and sends nothing |

ADMIN only. The rules are in [automation.md](automation.md#the-texts-of-the-emails). `GET /customers/:id/emails` and `GET /invoices/:id/emails` need the right to write to the customers.

## Import, Exports And Personal Data

```text
POST /customers/import?dryRun=
GET  /customers/:id/personal-data
POST /customers/:id/anonymize
GET  /exports/customers
GET  /exports/invoices
GET  /exports/payments
GET  /exports/workspace
GET  /account/personal-data
POST /workspace/close
```

See `docs/data-portability.md`.

## Audit Logs

```text
GET /audit-logs
```

Audit logs need the `audit.read` permission and are tenant-scoped.

Supported query parameters:

- `page`
- `pageSize` up to `100`
- `action`
- `entityType`
- `entityId`
- `actor`, a part of the name or the email of the author
- `from` and `to`, two instants. The second one is not included

Results are returned newest first by `createdAt`.

The response does not expose `tenantId`; tenant isolation is enforced from the authenticated request context.

## Analytics

```text
GET /analytics/summary
```

Returns tenant-scoped metrics:

- total customers
- active subscriptions
- past due, suspended, and upcoming subscriptions
- issued invoices
- paid invoices
- overdue invoices
- total revenue paid
- revenue this month
- total amount due
- overdue amount
- failed payments
- successful payments
- payment success rate
- estimated MRR, and MRR of active, past due, and suspended subscriptions
- `currency`, the one of the amounts, and `currencies`, all those that the company used. `?currency=USD` chooses another one
- subscriptions by plan

```text
GET /analytics/mrr?from=2027-01&to=2027-12&currency=EUR
GET /analytics/revenue?from=2027-01&to=2027-12&currency=EUR
GET /analytics/aging?currency=EUR&page=1&pageSize=20
```

Every parameter is optional. See the definitions in [billing-lifecycle.md](billing-lifecycle.md), section 15.

## Accounting

Needs the `accounting.manage` permission, and hidden from the support. See [accounting.md](accounting.md).

```text
GET  /accounting/settings
PUT  /accounting/settings
GET  /accounting/preview?from=2027-01-01&to=2027-01-31
POST /accounting/exports            { "from", "to", "format": "FEC" | "CSV" }
GET  /accounting/exports
GET  /accounting/exports/:id/file
```

## Versioning

The API is currently unversioned.

A `/v1` prefix can be introduced later if external API compatibility becomes a requirement.

## Online Payments

See `docs/online-payments.md`. The changes are for admins.

| Route | What it does |
|---|---|
| `GET /payment-account` | state of the Stripe account of the company |
| `POST /payment-account/onboarding` | address where the company creates or completes it |
| `POST /payment-account/refresh`, `DELETE /payment-account` | reads its state again, stops the online payments |
| `POST /invoices/:id/payment-link`, `.../payment-link/renew` | secret address of an invoice, a new one |
| `POST /invoices/:id/online-refunds` | gives back a payment made online: `amount`, `paymentId`, `reason`, `remainingAfter` |
| `GET /customers/:id/auto-pay`, `DELETE /customers/:id/auto-pay` | automatic payments of a customer |
| `POST /public/invoice`, `/pdf`, `/checkout`, `/stop-auto-pay` | for the holder of the link, with its `token` in the body |
| `POST /stripe/webhook` | events signed by Stripe |

## Customer Portal

See `docs/customer-portal.md`. The routes `/portal` are for the customers, with their own session.

| Route | What it does |
|---|---|
| `GET /portal/companies/:key` | name of the company, without a session |
| `POST /portal/links` | sends a link: `company`, `email`. Always `204` |
| `POST /portal/session`, `DELETE /portal/session`, `DELETE /portal/sessions` | opens a session with the `token` of a link, closes it, closes them all |
| `GET /portal/me`, `PATCH /portal/me` | customer, company, what remains to pay, payment method. Changes the address and the language |
| `POST /portal/payment-method`, `DELETE /portal/payment-method` | address of the Stripe page that saves one, stops the automatic payments |
| `GET /portal/invoices`, `/:id`, `/:id/pdf`, `/:id/credit-notes/:creditNoteId/pdf` | 20 invoices a page |
| `POST /portal/invoices/:id/checkout` | address of the Stripe page that pays it: `savesMethod` |
| `GET /portal/payments` | payments and refunds, 20 a page |
| `GET /portal/subscriptions`, `POST .../:id/cancel`, `.../:id/undo-cancellation` | subscriptions, and their end |
| `GET`, `POST`, `DELETE /customers/:id/portal-access` | for the company: state, sends a link, removes the access |

## Electronic Invoicing

See `docs/e-invoicing.md`. The changes are for admins, and stay possible when the plan of the company has ended.

| Route | What it does |
|---|---|
| `GET /e-invoicing` | platform, account of the company without its secret, what is missing |
| `PUT /e-invoicing/account`, `DELETE /e-invoicing/account` | saves the credentials once the platform accepted them, forgets them |
| `POST /e-invoicing/sync` | runs the exchange now |
| `GET /e-invoicing/invoices/:id`, `.../credit-notes/:id` | what is missing, sending, statuses, payments told |
| `GET /e-invoicing/invoices/:id/xml`, `.../credit-notes/:id/xml` | the file, as it was sent or as it would be |
| `POST /e-invoicing/invoices/:id/send`, `.../credit-notes/:id/send` | sends the document, once |
| `POST /e-invoicing/invoices/:id/payments/retry` | sends again the payments that the platform refused |

## Accounts, Roles And Security

See [access-and-security.md](access-and-security.md).

## Selling RevenueOps

See `docs/selling-revenueops.md`.

| Route | Who | |
| --- | --- | --- |
| `GET /public/offers` | anybody | published offers |
| `GET /workspace/plan` | members | plan, usage, and what the owner can do |
| `POST /workspace/plan/checkout` | owner | `{ offerId }`, answers the address of the Stripe page |
| `POST /workspace/plan/portal` | owner | address of the Stripe portal |
| `POST /workspace/plan/refresh` | owner | reads the subscription at Stripe again |
| `GET`, `POST`, `DELETE /workspace/support-access` | admins | `{ hours }`: 1, 24 or 72 |
| `POST /team/members/:id/ownership` | owner | `{ currentPassword }` |
| `POST /stripe/platform-webhook` | Stripe | signed events of the account of RevenueOps |
| `GET /platform/workspaces`, `GET /platform/workspaces/:id` | staff | companies |
| `PUT /platform/workspaces/:id/plan` | staff | pilot or trial, with a reason |
| `POST /platform/workspaces/:id/plan/sync`, `/reopen` | staff | |
| `POST /platform/workspaces/:id/support-session` | staff | needs the access given by the company |
| `POST /platform/support-session/leave` | staff | |
| `GET`, `POST /platform/offers`, `PUT /platform/offers/:id` | staff | |
| `GET /platform/actions` | staff | journal |

A read-only workspace answers 402 to a change. A limit of the offer answers 409.
