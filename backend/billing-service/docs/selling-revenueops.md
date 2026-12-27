# Selling RevenueOps

What a company pays to use RevenueOps. It is separate from what the customers of this company pay it, which is in [online-payments.md](online-payments.md): another Stripe product, another webhook endpoint, other tables.

**State of the verification.** Tested against the simulator (`test/utils/stripe-simulator.ts`), and accepted by `stripe-mock`. It has never run against Stripe itself: do the [checks with a test account](#checks-with-a-test-account) first. The offers, the prices, the VAT of these sales and the legal pages are still to be decided.

## Offers

An offer has a price, a free trial, and limits on customers and members. The staff edits them in the internal administration. With a Stripe price (`price_...`), the amount, the currency and the period are read from Stripe, so that what is shown is what is collected. An offer without an amount is "on request".

**As long as no offer is published, nothing changes**: new and existing companies are pilots, without a limit nor an end. Companies that existed before the first offer stay pilots.

The limits are checked under the lock of the company. When they become lower, what the company already has stays.

## Status of a company

```text
PILOT ──► TRIALING ──► ACTIVE ◄──► PAST_DUE
              │           │            │
              └───────────┴──► ENDED ◄─┘
```

A workspace is **read-only** when:

- the trial has ended without a subscription
- a payment has failed for 14 days (`GRACE_DAYS`)
- the subscription has ended

Nothing is deleted. Reading, exports, the account, the team removals, the anonymization of a customer, refunds and the subscription itself still work. Other changes answer 402. The scheduled jobs no longer create or send anything for this company, but still follow what is already due. Its customers can still pay their invoices.

The owner gets an email three days before the end of the trial.

## Owner

One admin owns the workspace: the one who signed up. The owner alone subscribes, opens the Stripe portal, closes the workspace, and hands the ownership over to another admin with their password. They cannot be deleted or demoted. A workspace without an owner lets every admin act as one.

## Stripe Billing

- the subscription is made on a Stripe Checkout page, which keeps the remaining days of the trial
- the payment method, the invoices, a change of offer and the cancellation are in the customer portal of Stripe
- an event only says that something changed: the state is read again at Stripe, under a lock. Repeated, late or unordered events give the same result
- two subscriptions for one company are reported in the logs, never canceled automatically
- closing a workspace cancels the subscription first. If Stripe refuses, the workspace stays open

## Internal administration

`/platform` in the dashboard, for the accounts with `isStaff`. No route of the API gives this right, only a script on the server:

```bash
STAFF_EMAIL=someone@example.com npm run db:set-staff
STAFF_EMAIL=someone@example.com STAFF=false npm run db:set-staff
```

The staff sees the companies, their owner, their plan, their number of customers and members, and what fails. **Not their customers nor their invoices.** It can grant a pilot or a trial, read a subscription again at Stripe, and open a closed workspace again. Each action is in a journal that is only added to, and the company sees in its audit logs what concerns it.

Above the list, `GET /platform/overview` counts the open companies, the trials that end within 7 days, the paying ones and the late ones. The monthly revenue adds the current price of the offer of each paid subscription, a yearly one divided by 12: it is an estimate, Stripe has the real amounts.

These routes refuse an account without two-factor authentication, once `TWO_FACTOR_SECRET_KEY` is set. **Set it before giving this right in production**: without the key, a password alone opens the administration. See [access-and-security.md](access-and-security.md).

## Support visits

An admin of the company opens the workspace to the support for 1, 24 or 72 hours, and can end it at any time: the visit stops at the next request. During a visit, every change is refused, and so are the exports and the personal data of a customer. The start, the end and the reason are in the audit logs of the company.

## Configuration

1. In the Stripe account of RevenueOps, create a product and a recurring price for each offer, and set up the customer portal with these prices
2. Add a webhook endpoint for **your account**: `https://<api>/stripe/platform-webhook`, with `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`
3. Set `STRIPE_PLATFORM_WEBHOOK_SECRET`, next to the variables of [operations.md](operations.md). Without it, nobody can subscribe
4. Optional: `NEXT_PUBLIC_CONTACT_EMAIL` in the dashboard, for the contact link of the public pages
5. Create the offers hidden, check them, then publish them

## Checks with a test account

- subscribe during a trial, with the card `4242 4242 4242 4242`: no payment before its end
- end the trial with a test clock, then renew with the card `4000 0000 0000 0341`: the status becomes `PAST_DUE`, then recovers with another card
- change the offer, then cancel, in the portal
- close a workspace that has a subscription

## Before any real sale

- the legal pages (`frontend/admin-dashboard/src/features/legal/documents.ts`) are drafts: complete them, have them validated, then remove the notice, allow their indexing, and record the acceptance of the terms at the sign up
- decide the VAT of these sales, and set it up in Stripe
- decide how long the data of an ended company is kept
