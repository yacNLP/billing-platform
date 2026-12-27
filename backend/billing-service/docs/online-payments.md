# Online Payments

A company connects its own Stripe account, and its customers pay their invoices there. RevenueOps stays the reference for the subscriptions, the invoices and what is due: Stripe only collects.

**State of the verification.** The code was tested against a simulator (`test/utils/stripe-simulator.ts`), and its requests were accepted by `stripe-mock`, which checks them against the public description of the Stripe API. It has never run against Stripe itself. Do the [checks with a test account](#checks-with-a-test-account) before any use.

## Who holds the money

Each company has its own Stripe account, with the full Stripe dashboard. The payments are direct charges on that account: the money, the fees, the disputes and the negative balances are between the company and Stripe. RevenueOps takes no commission, and never sees a card number.

The feature is off without `STRIPE_SECRET_KEY`. A live key is refused unless `STRIPE_LIVE_MODE_ENABLED=true`, so that a copied key is not enough to take real money.

## The page of an invoice

`/pay#<token>` shows one invoice to whoever has the link: the amounts, the PDF, and the payment. It gives no access to the other invoices of the customer.

- the token has 256 random bits. It is after the `#`, which browsers send to no server, then in the body of the requests: no access log holds it
- an admin copies the link from the invoice, or replaces it: the previous one stops working at once
- the emails of an invoice include it when the company can be paid online
- the routes are limited to 60 requests a minute for an address

## A payment

```text
OPEN ──► PROCESSING ──► SUCCEEDED
  │           └───────► FAILED
  └──► CANCELED
```

`OnlinePayment` is an attempt. A `Payment` exists only once the money is received, or once an attempt failed for good. A direct debit stays `PROCESSING` for several days: the invoice is then neither late, reminded nor payable again.

**Nothing is collected twice:**

- a partial unique index allows one attempt in progress for each invoice. It is reserved under the lock of the invoice, before Stripe is asked
- each request that moves money has an idempotency key. After a day, when Stripe forgets it, the payment is searched by its reference before another one is made
- starting again, a payment by hand, a credit note, a void, a disconnection or the closing of the workspace closes the open payment pages
- an automatic charge that was interrupted is looked up at Stripe before anything else. If Stripe does not know it, the invoice is read again: when it was paid, credited or contested since, the attempt is canceled, and only what remains is asked for. For 5 minutes, it is left to the process that may still wait for the answer
- a payment page is only given to the customer if the balance did not change while Stripe prepared it
- a payment recorded in the instant between this check and the answer of Stripe cannot be seen: both are then real
- what still arrives twice is recorded, since the money is there, and the action center asks to give it back

## The events

`POST /stripe/webhook` checks the signature on the exact bytes received. An event is handled once (`StripeEvent`), and only says when to look: the state is read from Stripe, then written under the lock of the invoice. Events that are repeated, late or in the wrong order give the same result. When the handling fails, the answer is `500` and Stripe sends the event again. The `collect-payments` job checks what is in progress, for an event that never came.

## Automatic payments

The customer accepts them on the page of an invoice or in their [portal](customer-portal.md), where they can also change their payment method, with a box that is not ticked in advance. They, or an admin, can stop them at any time. The agreement and its end are in the audit log.

An invoice is charged on its due date by `collect-payments`. After a refusal, it is tried again after 3 days, then 5 more. There is no new attempt when the refusal is final (expired or stolen card, withdrawn mandate, authentication needed). Each failure is emailed to the customer with the link of the invoice, and shown in the action center. A new payment method starts again from zero. An invoice that was refunded or contested is never charged again automatically.

## Refunds and disputes

- a refund from RevenueOps follows the usual rule: a credit note first, then the money. It is written, then sent to Stripe, and canceled if Stripe refuses it
- a refund asked online reserves its money on the invoice at once, so that it is not given back twice. It counts as money given back only once Stripe confirms it: in the analytics, the customer page and the accounting entries, on the day of the confirmation. A bank can take several days
- a refund that fails before its confirmation was never in the books. One that fails afterwards has two entries: the refund, then its cancellation
- when the company removes RevenueOps in Stripe, the refunds still waiting are canceled: look in Stripe, then record by hand those that were made
- a refund made in the Stripe dashboard is recorded too. Without a credit note, the invoice is due again
- a contested payment appears in the action center until the company answers in Stripe. If it is lost, the money is recorded as taken back and the invoice is due again. If it is won later, this is undone
- a payment or a refund made online cannot be canceled by hand

A SEPA debit can be contested without a reason for 8 weeks, and for 13 months when it was not authorized.

## Personal data

Stripe receives the name and the email of the customers who open a payment page. Anonymizing a customer deletes them at Stripe, with their payment method; when Stripe does not answer, the next job does it. The links of their invoices stop working.

If the company removes RevenueOps in its Stripe dashboard, RevenueOps can read nothing more there: the attempts in progress are closed, the automatic payments stop, and what arrives afterwards has to be recorded by hand.

## Try it without Stripe

```bash
npm run stripe:simulator
STRIPE_SECRET_KEY=sk_test_simulator STRIPE_WEBHOOK_SECRET=whsec_simulator \
  STRIPE_API_URL=http://127.0.0.1:12112 npm run start:dev
```

## Checks With A Test Account

Needs a Stripe account with Connect enabled in test mode. No real money moves.

1. Create a webhook endpoint for `https://<api>/stripe/webhook` that listens to **connected accounts**, with these events: `account.updated`, `account.application.deauthorized`, `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `setup_intent.succeeded`, `payment_intent.processing`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`. Use the API version of the installed `stripe` package.
2. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, connect a company from the settings, and complete the account with the test data of Stripe.
3. Pay an invoice with `4242 4242 4242 4242`, then one with a card that asks for an authentication, and one with a SEPA test account.
4. Accept the automatic payments, set the due date in the past in the test database, and run `collect-payments`. Do it again with a card that is refused later.
5. Save a payment method from the customer portal, without paying, then change it.
6. Refund from RevenueOps, then from the Stripe dashboard.
7. Open a dispute with the test card made for it, and lose it.
8. Send an event again from the Stripe dashboard: nothing changes.

Before real payments: enable the payment methods in Stripe, have the text of the agreement and the terms of sale checked, and have an accountant confirm how the fees, the refunds and the disputes are booked.
