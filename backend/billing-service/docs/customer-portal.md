# Customer Portal

A page where the customers of a company find their invoices, payments and subscriptions: `/portal/<key of the company>`. It is off until an admin opens it in the settings, and nobody is told about it automatically.

## Signing in

There is no password, and no account: a customer proves that they read the email address that the company has for them.

- they type their email, or an admin sends them a link from the page of the customer
- a link works once. It is valid for 30 minutes when they ask for it, and 7 days when the company sends it. One a minute and five an hour at most for a customer
- the answer is the same whether the address is known or not
- the secret of the link is after the `#`, which no server receives. A click opens the session, so that the programs that check the links of the emails do not use it up
- only the hash of the links and of the sessions is stored. The session is a cookie that the scripts of the page cannot read. It lasts 7 days
- without email delivery (`EMAIL_MODE=noop`), the admin gets the link and hands it over

Sharing the mailbox is sharing the portal. A company with several people behind one address gives them all the same access.

The access ends at once when an admin removes it, when the email of the customer changes, when they are anonymized, when the portal is closed, and when the workspace is closed. A customer can also sign out of all their browsers.

## What a customer can do

| | |
|---|---|
| Invoices | read, download with their credit notes, pay online when the company is connected to Stripe, otherwise see where to send a transfer |
| Payments | read their payments and refunds |
| Payment method | save one for the automatic payments, change it, stop them |
| Details | correct their address and their language. The name, the email, the SIREN and the VAT number stay with the company |
| Subscriptions | read. End one at the end of its period, and change their mind, when the company allows it |

A customer cannot end a subscription at once, nor undo a cancellation that the company decided. What they end appears in the action center until the last period is over. What they do is in the audit log, as done by the customer.

## Isolation

The session of a customer and the one of a dashboard account are two different things, with two cookies: neither opens the routes of the other. The company and the customer are read from the session, never from the request, and each query filters on both. Something that belongs to someone else answers `404`.

## Limits

- a customer belongs to one company: someone who is a customer of two companies has two portals
- the portal is on the domain of RevenueOps, without the logo of the company
- saving a payment method was only tested against the simulator: see [online-payments.md](online-payments.md)
- the text by which a customer allows the automatic payments has to be validated by a professional
