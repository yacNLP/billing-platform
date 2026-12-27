# Billing Lifecycle

This document explains how the main billing flow works in the current version.

## Overview

The billing lifecycle connects:

```text
Customer -> Product -> Plan -> Subscription -> Invoice -> Payment -> Analytics
```

Billing jobs handle overdue invoices, past due subscriptions, expirations, renewals, and due invoice generation. An admin can run them, or they can run on a schedule.

## 1. Catalog Setup

Before billing can happen, an admin creates:

- a customer
- a product
- a plan attached to that product

The plan defines:

- amount in minor units
- currency
- billing interval
- interval count
- active state

Supported intervals:

- `DAY`
- `WEEK`
- `MONTH`
- `YEAR`

## 2. Subscription Creation

An admin creates a subscription by selecting:

- customer
- active plan
- optional quantity and discount
- optional start date
- optional `cancelAtPeriodEnd`

Rules:

- the customer and plan must belong to the same tenant
- the plan must be active
- the customer cannot already have an `ACTIVE` subscription to the same product
- a customer with a `PAST_DUE` or `SUSPENDED` subscription to the same product needs a confirmed replacement (see [Replacement](#12-replacement))

When the subscription is created:

- status is set to `ACTIVE`
- current period start/end are calculated. A period covers whole days, in UTC: it starts at midnight of its first day, whatever the hour of the creation, and ends at the midnight where the next one starts. The last day printed is the day before that end
- plan price/currency/interval are snapshotted
- with a start date in the future, nothing is billed and nothing counts in the MRR until that date. The invoice generation job then bills the first period. Before that date it can be canceled, not suspended
- without a trial, an initial invoice is created for the current period
- with a trial (`trialDays` of the plan), the first period is the trial: `trialEnd` is set and nothing is billed until the renewal job opens the first paid period. A manual invoice for the trial is refused

The snapshot matters because future plan edits should not rewrite the economic terms of an already-created subscription.

## 3. Invoice Generation

Invoices represent billing for a subscription period.

Invoice statuses:

- `ISSUED`
- `PAID`
- `VOID`
- `OVERDUE`

Rules:

- an invoice belongs to a customer and subscription
- an invoice has a period start/end
- overlapping invoices for the same subscription are rejected
- the system must not create duplicate invoices for the same subscription period. Once voided or credited in full, an invoice can be replaced by hand for the same period; the jobs never do it
- with the `STANDARD` VAT regime, the plan prices are without VAT, and it is added to each invoice. See [invoicing.md](invoicing.md)
- a renewal whose invoice would lack a mandatory detail waits, unchanged, until it is completed. See [invoicing.md](invoicing.md#mandatory-details)
- a period that starts while the service is suspended is not billed, even by hand
- an invoice is in the currency of its subscription
- numbers follow each other without a gap in each tenant (`Tenant.lastInvoiceNumber`), whatever happens at the same time
- generated invoices are due after the payment terms of the tenant settings (30 days by default)

## 4. Payment Recording

Payments are linked to invoices.

Payment statuses:

- `SUCCESS`
- `FAILED`

Rules:

- payment currency must match the invoice currency
- an invoice can be paid in several times, and is `PAID` once nothing is left to pay
- two concurrent payments never record the same money twice: each one says what must be left after it
- a payment recorded by mistake is canceled with a reason, never deleted
- a payment above the balance leaves money to give back, which the action center shows until a refund is recorded
- settling the last overdue invoice moves a `PAST_DUE` subscription back to `ACTIVE`, but never resumes a `SUSPENDED` one
- a failed payment is recorded but does not mark the invoice paid
- provider fields are metadata only

Online payments go through Stripe: see [online-payments.md](online-payments.md).

## 5. Mark Overdue Invoices

Admin job:

```text
POST /admin/jobs/mark-overdue-invoices
```

Behavior:

- scans `ISSUED` invoices
- if `dueAt < now`, marks them `OVERDUE`
- never touches `PAID`
- never touches `VOID`

Returns:

```ts
{
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
}
```

## 6. Update Past Due Subscriptions

Admin job:

```text
POST /admin/jobs/update-past-due-subscriptions
```

Behavior:

- scans `ACTIVE` subscriptions
- if a subscription has at least one unpaid `OVERDUE` invoice, moves it to `PAST_DUE`
- moves `PAST_DUE` subscriptions whose overdue invoices are settled back to `ACTIVE`
- leaves alone a subscription marked `isReplaced`: the action center asks an admin to decide
- does not touch `SUSPENDED`
- does not touch `CANCELED`
- does not touch `EXPIRED`

## 7. Generate Due Invoices

Admin job:

```text
POST /admin/jobs/generate-due-invoices
```

Behavior:

- scans `ACTIVE` and `PAST_DUE` subscriptions: a late payment does not stop billing
- ensures the current subscription period has an invoice
- does not create next-period invoices
- skips already billed periods, and subscriptions that have not started
- respects the anti-overlap invoice rule

This job is idempotent: running it twice should not create duplicate invoices for the same period.

## 8. Renew Due Subscriptions

Admin job:

```text
POST /admin/jobs/renew-due-subscriptions
```

Behavior:

- scans `ACTIVE` and `PAST_DUE` subscriptions whose current period already ended
- skips subscriptions with `cancelAtPeriodEnd = true`
- opens the next period of the subscriptions with exactly one period due
- skips those that missed several periods, unless the run is a confirmed catch-up
- ensures an invoice exists for each new period
- refuses to leave a current period that nobody billed, which would lose it: the subscription is reported as failed until the invoice generation job has run
- keeps the original billing day after a short month (31 Jan, 28 Feb, 31 Mar)
- skips invoice creation if the new period is already billed

### Catch-up

Billing several missed periods at once needs a dry run first:

1. `GET /admin/jobs/renew-due-subscriptions/preview` lists each period and amount to bill, and returns a `confirmation`. Nothing is written.
2. `POST /admin/jobs/renew-due-subscriptions` with `{ "catchUpConfirmation": "<confirmation>" }` bills them, at most 12 periods per subscription and per run.

If anything changed since the dry run, the answer is `409` and nothing is billed. The scheduler never catches up: these subscriptions appear in the action center.

This job owns next-period renewal behavior.

## 9. Cancellation

Subscriptions can be canceled:

- immediately
- at period end

For period-end cancellation:

- the subscription keeps its status, `ACTIVE` or `PAST_DUE`. A `SUSPENDED` one can only be canceled immediately
- `cancelAtPeriodEnd` is set
- the renewal job skips it
- `PATCH /subscriptions/:id/undo-cancellation` makes it renew again, until the period is over
- `POST /admin/jobs/expire-ended-subscriptions` moves it to `EXPIRED` once the period is over, even if it is `PAST_DUE` or `SUSPENDED`: its unpaid invoices are still due

## 10. Statuses And Transitions

| Status | Service | Billed | In the estimated MRR |
| --- | --- | --- | --- |
| `ACTIVE` | maintained | yes | yes, except a trial |
| `PAST_DUE` | maintained | yes | yes, shown separately |
| `SUSPENDED` | stopped | no new period | no, shown separately |
| `CANCELED`, `EXPIRED` | ended | no | no |

| From | To | Triggered by |
| --- | --- | --- |
| `ACTIVE` | `PAST_DUE` | an unpaid overdue invoice (job) |
| `PAST_DUE` | `ACTIVE` | the last overdue invoice is settled (payment or job) |
| `ACTIVE`, `PAST_DUE` | `SUSPENDED` | an admin confirms a suspension |
| `SUSPENDED` | `ACTIVE` | an admin confirms a resumption, no overdue debt |
| `SUSPENDED` | `PAST_DUE` | an admin confirms a resumption, with an overdue debt |
| `ACTIVE`, `PAST_DUE`, `SUSPENDED` | `CANCELED` | an admin cancels immediately |
| `PAST_DUE`, `SUSPENDED` | `CANCELED` | an admin confirms a replacement |
| `ACTIVE`, `PAST_DUE`, `SUSPENDED` | `EXPIRED` | set not to renew, and the period is over (job) |

`CANCELED` and `EXPIRED` are final. Every change of status is saved with its history, in the same transaction, and `GET /subscriptions/:id/history` returns it.

## 11. Suspension And Resumption

RevenueOps does not control the service. It never suspends or resumes on its own: an admin confirms what really happened, and when. The date can be in the past, never in the future.

Each change has a preview, which writes nothing, and a confirmation:

```text
GET   /subscriptions/:id/suspension-preview?effectiveAt=<date>
PATCH /subscriptions/:id/suspend    { effectiveAt, confirmation, note? }
GET   /subscriptions/:id/resumption-preview?effectiveAt=<date>
PATCH /subscriptions/:id/resume     { effectiveAt, confirmation, note? }
```

The `confirmation` comes from the preview. It covers the amounts, the periods, the payment terms of the invoices to issue, and the debts. If a payment, a job, or another admin changed them since, the answer is `409` and the preview must be read again. Sending the same request twice changes nothing more.

Suspension:

- a period that started before the suspension is due in full, without proration. If it was not billed yet, it is billed on confirmation
- no period that starts after it is billed
- earlier debts stay due and payable
- an invoice already issued for a period that starts after it is never changed automatically. It gets a regularization

Regularization of an invoice, `PATCH /invoices/:id/regularization { resolution, note }`:

- `KEPT_DUE`: the invoice stays as it is
- `VOIDED`: for an unpaid invoice only
- `HANDLED_EXTERNALLY`: for a paid invoice that was refunded or credited outside RevenueOps

Resumption:

- needs a decision on each regularization first
- inside a period that is already covered (billed, or trial), the cycle is kept and the next invoice comes at its end
- otherwise a new cycle starts at the resumption, and its first period is billed on confirmation. It starts at midnight of that day, unless the previous period ended later on the same day. Later periods follow its day, kept in `billingAnchor`
- is possible with a debt: the preview shows it, and the subscription returns to `PAST_DUE` if a part is overdue
- a subscription set not to renew keeps its end date

## 12. Change Of Plan, Quantity And Discounts

A subscription costs `quantity * amountSnapshot - discount` for each period, without VAT. `amountSnapshot` is the agreed price of **one** unit: a new price of the plan does not change it.

```text
GET    /subscriptions/:id/changes/preview?when=&planId=&quantity=
POST   /subscriptions/:id/changes           { when, planId?, quantity?, confirmation }
DELETE /subscriptions/:id/changes/waiting
PUT    /subscriptions/:id/discount          { rate | amount, periods? }
DELETE /subscriptions/:id/discount
```

Without `planId`, the plan and its agreed price are kept. With it, even for the same plan, the price is the one of the plan today. The new plan belongs to the same product and has the same currency. A suspended or replaced subscription cannot change.

`when=NOW`:

- the days that are left are counted from today, today included, over the days of the period: 7 of 10 for a change on the fourth day
- more expensive: one more invoice, for the difference on these days
- cheaper: a credit note on the latest invoice of the period, then on the first one. It never exceeds what they still have, and the preview says what cannot be credited (`notCredited`) and what was already paid (`toRefund`)
- a change undone on the same day costs exactly nothing
- nothing is billed during a trial, before the start, or when the invoice of the period was canceled. The next period has the new price
- a plan with another billing interval can only start at the next period, except during a trial or before the start
- `409` when the current period is not billed or is over: run the jobs first

`when=NEXT_PERIOD`:

- nothing is issued. The price is the one of the day of the request, and the renewal applies it
- one change waits at most: another one, made later, replaces it
- it is forgotten when the subscription ends, and refused when the subscription is set not to renew
- a resumption that opens a new cycle applies it too
- a new interval starts from that day: it becomes the `billingAnchor`

Discounts:

- a rate in basis points, or an amount for each period, for a number of `periods` or until it is ended. It has to leave at least one cent to pay: a free period is a trial
- one at a time: a new one replaces it
- it counts from the next invoice, never on one already issued. Given with a new subscription, it counts from the first paid period
- the invoice shows it on its line

Each change keeps the terms before and after, who asked for it, and its documents: `GET /subscriptions/:id/changes`. The MRR counts the quantity and the discount of the current period.

These rules are choices of the product. An accountant has to confirm them before real use, like the rest of [invoicing.md](invoicing.md).

## 13. Replacement

A new subscription ends the `PAST_DUE` or `SUSPENDED` one of the customer to the same product for good. `GET /subscriptions/replacement-preview?customerId=<id>&productId=<id>` shows it with its debts and the periods that would never be billed. Creation then needs its `confirmation` as `replacementConfirmation`. Its invoices stay due. Subscriptions to other products go on.

Older data can break the rule of one live subscription per product, or hold a `PAST_DUE` or `SUSPENDED` subscription next to a newer one. The migration closes nothing: it sets `isReplaced` on them. They are neither billed, reactivated nor resumed, and the action center asks an admin to decide:

- cancel it
- or keep it, with `PATCH /subscriptions/:id/keep`: it is billed again. If the other one is to the same product, it has to be canceled first

## 14. Action Center

`GET /revenue-actions` lists what needs an admin:

- `OVERDUE_INVOICE`, `FAILED_PAYMENT`, `PAST_DUE_SUBSCRIPTION`
- `SUSPENSION_DECISION`: the oldest unpaid invoice is late by the delay of the tenant settings or more (`suspensionDecisionDays`, 15 by default)
- `INVOICE_REGULARIZATION`: an invoice of a suspended period waits for a decision
- `READY_TO_RESUME`: a suspended subscription without overdue debt
- `BILLING_CATCH_UP`: several periods were missed
- `REPLACED_SUBSCRIPTION`: a subscription marked `isReplaced` has to be canceled or kept

## 15. Analytics

Analytics reads tenant-scoped operational data and computes:

- customer count
- subscription counts
- invoice counts
- paid revenue
- revenue this month
- amount due
- overdue amount
- payment counts
- payment success rate
- MRR of active, past due, and suspended subscriptions. The estimated MRR is the sum of the first two
- subscriptions by plan

The MRR is an estimate of what is billed each month, not a revenue. The collected revenue is the sum of the amounts paid, whatever happened to the subscription. A refund made outside RevenueOps (`HANDLED_EXTERNALLY`) is not deducted from it, because its amount is not known. Void invoices count in no total, so what was billed always equals what was collected plus what is due.

Analytics is not stored as a separate ledger. It is derived from current billing data.

Every amount is in one currency. When a company has used several, the reader chooses one: they are never added up nor converted.

### Reports over time

The months are in UTC, twelve by default and 36 at most.

- `GET /analytics/mrr`: the MRR at the end of each month, and what made it move. It is computed again from the start, trial, changes, discounts, suspensions and end of each subscription, so a date recorded late corrects the past. The daily snapshots of `record-mrr` are not used. The current month ends now, with the same MRR as the dashboard
- a contract is what a customer has for a product. A new subscription to the same product is an increase or a decrease, not a loss followed by a gain
- start + new + resumed + increases - decreases - suspended - lost = end, exactly. What starts and ends within one month does not appear
- a customer is lost when no paid subscription is left. A suspension is counted apart. Churn = customers lost / customers at the start. Revenue retention = what the contracts of the start still bring / MRR at the start
- older subscriptions that ended without a recorded date are left out, and counted in `undatedSubscriptions`
- `GET /analytics/revenue`: invoices and credit notes by day of issue, without VAT; payments and refunds by day of payment, VAT included. An invoice voided by an older version, without a credit note, counts for nothing
- `GET /analytics/aging`: what is still due now, by days after the due date, for the company and by customer

## Current Limits

The current lifecycle does not include:

- coupon codes that a customer enters
- prices by tier or by usage
- a change of product, or of currency
