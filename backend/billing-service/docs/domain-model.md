# Domain Model — RevenueOps Backend

The domain model represents a multi-tenant revenue operations platform for subscription businesses.

Each tenant manages its own customers, catalog, subscriptions, invoices, payments, jobs, and analytics data. Tenant isolation is the top-level rule.

## Multi-Tenancy

Most business entities include:

- `tenantId`
- a relation to `Tenant`

Isolation is enforced through:

- tenant-scoped Prisma queries
- request-scoped `TenantContext`
- composite unique constraints where needed
- e2e tests covering cross-tenant access

Examples:

- customer email is unique per tenant
- plan code is unique per tenant
- invoice numbers are tenant-scoped

## Core Entities

### Tenant

Represents an organization using the platform.

Owns:

- users
- customers
- products
- plans
- subscriptions
- invoices
- payments

### User

Represents a person who signs in. They can belong to several companies.

Important fields:

- `email`
- `password`
- `tenantId`: the company that they used last

### Membership

Links a user to a company, once at most.

- `role`: `ADMIN`, `BILLING`, `ACCOUNTANT`, `SUPPORT` or `USER`
- `extraPermissions`: what is added to the role
- `isOwner`: one owner at most for a company, enforced by an index

`User.role` and `User.isOwner` are what the version before the memberships used. They are kept in the database for a rollback, and no longer read: `older-version-sign-in-open.sql` brings them up to date. `User.password` is the column `passwordHash`.

### TwoFactor, RecoveryCode

The encrypted secret of the phone of a user, and the hashes of their recovery codes. See [access-and-security.md](access-and-security.md).

### Customer

Represents a client of the tenant.

Important fields:

- `name`
- `email`
- `tenantId`

Rules:

- email is unique per tenant
- a customer can have one live subscription (`ACTIVE`, `PAST_DUE`, or `SUSPENDED`) to each product

### PortalLink, PortalSession, PaymentMethodSetup

The access of a customer to the portal of the company, see [customer-portal.md](customer-portal.md): a link that works once, a signed in browser, both by their hash only, and a page of Stripe where the customer saves a payment method, one open at a time. `Customer.portalBlockedAt` is set when an admin removed the access.

### Product

Represents a sellable product family or service category.

Important fields:

- `name`
- `description`
- `isActive`
- `tenantId`

Relations:

- one product can have many plans

### Plan

Represents a pricing offer attached to a product.

Important fields:

- `code`
- `name`
- `productId`
- `amount`
- `currency`
- `interval`
- `intervalCount`
- `trialDays`
- `active`
- `deletedAt`

Rules:

- code is unique per tenant
- `productId` is immutable after creation
- plans use soft delete
- deleted plans are excluded from normal list queries
- pricing lives on the plan, not on the product
- a new plan uses the currency of the tenant settings. The currency stays stored on each plan, subscription and invoice, so that a tenant could use several later

`trialDays` is the length of the free trial given to new subscriptions. `0` means no trial.

### Subscription

Represents the recurring commercial relationship between a customer and a plan.

Important fields:

- `customerId`
- `planId`
- `productId`: always the product of the plan, set by a trigger
- `status`
- `isReplaced`: older data that waits for a decision, see [Replacement](billing-lifecycle.md#13-replacement)
- `currentPeriodStart`
- `currentPeriodEnd`
- `cancelAtPeriodEnd`
- `billingAnchor`: the day later periods are aligned on, after a resumption that started a new cycle
- `endedAt`
- `quantity`, and the pricing snapshots: `amountSnapshot` is the price of one unit

Statuses:

- `ACTIVE`
- `CANCELED`
- `EXPIRED`
- `PAST_DUE`: a payment is late, the service is maintained and billed
- `SUSPENDED`: the service is stopped, no new period is billed

Rules:

- one customer can have one live subscription to each product. The database enforces it (`Subscription_one_live_per_product_key`). Several contracts for one product would need a contract identifier in that index, and in `liveContract`, the only place of the code that holds the rule
- plan price, currency, interval, and interval count are snapshotted at creation, and change only with a confirmed change of the subscription
- creating a subscription creates the initial invoice, unless it has a trial or starts later
- subscriptions can be canceled immediately or scheduled for period end
- a subscription with a trial has a `trialEnd`; its first period is the trial, which is neither billed nor counted in the MRR
- a `PAST_DUE` subscription returns to `ACTIVE` once its overdue invoices are settled, unless `isReplaced` is set or it was set not to renew and its period is over
- only an admin suspends or resumes a subscription, after a preview
- due subscriptions are renewed by the renewal job, ended ones expired by the expiration job

The transitions are described in [billing-lifecycle.md](billing-lifecycle.md#10-statuses-and-transitions).

### SubscriptionSuspension

One effective interruption of the service: `suspendedAt`, `endedAt`, how it ended (`RESUMED`, `CANCELED`, `EXPIRED`, `REPLACED`), and the notes and admins of both confirmations. A subscription has at most one open suspension.

### SubscriptionChange, SubscriptionDiscount

- `SubscriptionChange`: a change of plan, price or quantity, with the terms before and after. It waits for the next period, then is applied (`appliedAt`, `effectiveAt`) or forgotten (`canceledAt`). At most one waits. The invoices and credit notes that it issued refer to it
- `SubscriptionDiscount`: a rate or an amount, from `startsAt` to `endsAt`, off the periods that start between them. Kept once ended

### InvoiceRegularization

An invoice issued for a period that turned out to be suspended, and the decision of an admin: `KEPT_DUE`, `VOIDED`, or `HANDLED_EXTERNALLY`. The resolution is empty until then.

### Invoice

Represents a financial document for a subscription period.

Important fields:

- `invoiceNumber`
- `customerId`
- `subscriptionId`
- `status`
- `amountDue`
- `amountExclTax`, `amountTax`: empty when the VAT is not specified
- `amountPaid`, `amountCredited`
- `snapshot`: the seller, the buyer, the VAT rules and the look (`DocumentLogo`, color, texts) on the day of the issue
- `currency`
- `periodStart`
- `periodEnd`
- `issuedAt`
- `dueAt`
- `paidAt`
- `voidedAt`

Statuses:

- `ISSUED`
- `PAID`
- `VOID`
- `OVERDUE`

Rules:

- invoice numbers are tenant-scoped
- no duplicate invoice is created for the same subscription period, unless the first one is voided or credited in full
- the database refuses to change an issued invoice, its lines, its credit notes, and their PDF
- overlapping invoice periods for a subscription are blocked
- paid and void invoices are not changed by overdue jobs

### Payment

Represents a payment attempt or payment record linked to an invoice.

Important fields:

- `invoiceId`
- `status`
- `amount`
- `currency`
- `provider`
- `providerReference`
- `paidAt`
- `failureReason`

Statuses:

- `SUCCESS`
- `FAILED`

Rules:

- currency must match the invoice currency
- successful payments mark the invoice as `PAID` once nothing is left to pay
- a canceled payment keeps its row, with `canceledAt` and `cancelReason`
- failed payments are recorded without marking the invoice paid

### InvoiceLine, CreditNote, Refund, StoredDocument

- `InvoiceLine`: what an invoice bills, with its discount and its VAT rate
- `CreditNote`, with its own lines and its own numbers (`CN-<tenant>-000001`): corrects an invoice, in full or in part
- `Refund`: money given back outside RevenueOps, for what was paid in excess
- `StoredDocument`: the PDF of an invoice or a credit note, made once, with its SHA-256
- `EInvoice`: the electronic life of an invoice or a credit note, with its latest status. `EInvoiceFlow` is each file given to the platform, kept as it was sent; `EInvoiceEvent` each status received, only added; `EInvoicingAccount` the credentials of the company, encrypted

See [invoicing.md](invoicing.md).

## Relationship Overview

```text
Tenant
 ├── Users
 ├── Customers
 │    ├── Subscriptions
 │    ├── Invoices
 │    └── Payments through invoices
 ├── Products
 │    └── Plans
 │         └── Subscriptions
 ├── Invoices
 └── Payments
```

## Billing Intervals

Supported billing intervals:

- `DAY`
- `WEEK`
- `MONTH`
- `YEAR`

`intervalCount` allows cadences such as every 1 month, every 3 months, or every 1 year.

## Analytics Model

Analytics is derived from tenant-scoped operational data.

Current metrics include:

- total customers
- active subscriptions
- past due and suspended subscriptions
- issued / paid / overdue invoices
- paid revenue
- revenue this month
- total amount due
- overdue amount
- payment counts and success rate
- estimated MRR, and MRR of active, past due, and suspended subscriptions
- subscriptions by plan

The MRR, the revenue and the unpaid invoices by age are also reported over time.

`AccountingSettings` holds the accounts and journals of a company, and `AccountingExport` each file given to its accountant, unchanged.

## Deletion Strategy

- Plans use soft delete.
- Products can be deleted only when not blocked by plan references.
- Financial records should be preserved through domain rules.

The model favors preserving billing history over destructive cleanup.
