# Automation

## The jobs

They run in this order, one at a time for a company:

| Job | What it does |
|---|---|
| `collect-payments` | charges the due invoices of the customers who agreed to it, and checks with Stripe what is in progress. See [online-payments.md](online-payments.md) |
| `mark-overdue-invoices` | an unpaid invoice whose due date has passed becomes `OVERDUE` |
| `update-past-due-subscriptions` | a subscription with an overdue invoice becomes `PAST_DUE`, and back |
| `generate-due-invoices` | bills the current periods that have no invoice |
| `expire-ended-subscriptions` | ends the subscriptions set not to renew |
| `renew-due-subscriptions` | opens and bills the next period |
| `send-invoices` | emails the new invoices, if the company chose it |
| `exchange-e-invoices` | reads the statuses at the approved platform, then sends it the new documents and payments. Does nothing until the company is connected. See [e-invoicing.md](e-invoicing.md) |
| `send-reminders` | emails the reminders that the company chose |
| `record-mrr` | keeps the MRR of the day |

Each one is idempotent: run twice, interrupted or started again, it neither bills, charges nor writes to a customer twice.

## The queue

A job is a row of `JobRun`, which is both the queue and the journal. It does not depend on the HTTP request that asked for it:

- `POST /admin/jobs/<job>` queues a run and waits for at most 10 seconds. A longer run is answered with `status: "RUNNING"`, goes on alone, and is read with `GET /admin/jobs/runs/:id`
- `JobRunnerService` takes the runs with `FOR UPDATE SKIP LOCKED`, three at a time in each API instance. A unique index allows one running job per company, whatever the number of instances
- a process renews the lease of its run every 30 seconds. If it stops, the lease ends after 2 minutes and another process, or the same one once restarted, starts the job again
- a scheduled job that stops before its end is tried again after 5, then 30 minutes. An item that fails does not stop the others: the run ends as `FAILED` with its count, and the item is taken again by the next run
- the journal keeps the finished runs for 90 days

## The schedule

`BILLING_JOBS_ENABLED=true` queues all the jobs of every company at the times of `BILLING_JOBS_CRON` (UTC). The last time is in `JobSchedule`:

- several instances queue the jobs once
- the times missed while the API was stopped make one run when it starts again
- turning the schedule on does not run the jobs at once

It is off by default. It needs an API that stays awake: a host that sleeps runs the jobs when a request wakes it up.

## Failures

A scheduled run that failed appears in the action center until the job succeeds, and an email tells the admins with a verified address, at most once a day for a company. The error itself is only in the logs and in Sentry: it can quote personal data.

## Automatic emails

Both are off by default, and only an admin with a verified address turns them on. They need `EMAIL_MODE=resend`: otherwise the jobs do nothing, so that an invoice never looks sent when it was not.

- **New invoices** (`isAutoSendEnabled`): the invoices created after it was turned on, once each, unless somebody already sent them
- **Reminders** (`reminderDays`): days after the due date, or before it when negative, six at most, from -30 to 180. A reminder states what remains to pay. A reminder of an invoice is sent once, which the database guarantees. When several days have passed, only the last one is sent. The days that had passed before the reminders were chosen are skipped

No reminder for a paid, void or fully credited invoice, for a customer whose `areRemindersEnabled` is `false`, nor for an invoice whose period waits for a regularization. A company sends at most 500 invoice emails in 24 hours; the rest leaves the next day.

An email can wait for hours when the provider does not answer. The invoice is therefore read again just before each attempt:

- a reminder, or the notice of a failed payment, is not sent any more once the invoice is paid, credited or void, while a payment is on its way, or while its period waits for a decision
- nor is a reminder once the company or the customer turned the reminders off, or a new invoice once the automatic sending is off or the invoice void
- a closed company only writes to its members about their account
- when what remains to pay changed, the message is written again with the right amount

An email dropped this way stays in the history of the invoice, `SKIPPED`, with the reason in `lastError`. A payment recorded in the instant when the provider receives the email is not seen.
