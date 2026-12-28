# Access And Security

Who can do what in a company, how an account signs in, and how somebody works in several companies.

## Roles

| Role | For | Can |
| --- | --- | --- |
| `ADMIN` | the manager | everything |
| `BILLING` | who bills | manage customers, catalog, subscriptions, invoices and payments, read the reports, export the lists |
| `ACCOUNTANT` | the accountant | read everything, export the accounting entries and the lists |
| `SUPPORT` | who answers the customers | edit customers, send them their invoices, payment links and portal access. Not the reports |
| `USER` | a colleague | read everything, change nothing |

An admin can add permissions to a role, never remove some: `customers.manage`, `customers.contact`, `catalog.manage`, `subscriptions.manage`, `invoices.manage`, `payments.manage`, `reports.read`, `accounting.manage`, `data.export`, `jobs.run`, `audit.read`, `privacy.manage`.

Three belong to the admins only, and cannot be added: `settings.manage`, `team.manage`, `workspace.manage`. Otherwise somebody could give themselves the rest. The owner is an admin who also pays for RevenueOps, closes the company and hands it over.

`src/auth/permissions.ts` holds the table. A route says what it needs with `@Requires('invoices.manage')`; a route without it is open to every member. **A new route that changes something needs it**: the test `route-permissions.e2e-spec.ts` lists the routes with each role. The dashboard hides what the user cannot do, but the API decides.

A change of role applies at the next request, wherever the person is signed in. `SUPPORT` is a colleague of the company; the support of RevenueOps is something else: see [selling-revenueops.md](selling-revenueops.md).

`SUPPORT` still reads the amounts of the invoices and of the payments, which it needs to answer. It does not read the totals of the company.

## Two-factor authentication

Offered when `TWO_FACTOR_SECRET_KEY` is set (`openssl rand -base64 32`), to a user whose address is verified. Any application that follows RFC 6238 works.

1. the password starts it, a first code confirms it. The other sessions of the account end
2. ten recovery codes are shown once. Each one works once, in place of the phone
3. at each sign in, `POST /auth/login` answers a `secondFactorToken` instead of a session. It is valid for 5 minutes and opens nothing else. `POST /auth/login/second-factor` takes it with a code

A code works once. Five wrong codes in a row block the second step for 15 minutes, and the person receives an email: somebody else has their password. A password reset does not turn the second factor off.

It is **required** for the internal administration of RevenueOps, and for each member of a company whose admin asked for it in the settings. Until they turn it on, they only open their account.

The secret of the phone is encrypted with the key (AES-256-GCM), the recovery codes are hashed.

- **A lost phone, without a recovery code**: check who asks, another way than by email, then `USER_EMAIL=someone@example.com npm run db:reset-two-factor` on the server. It is in the audit log
- **The key**: keep a copy out of the server. With another key, every code of a phone is refused, and only the recovery codes still work. Without the key, the second factor is neither offered nor required any more; accounts that have it keep needing it at sign in

Not done: security keys and passkeys, a device that is remembered, single sign-on.

## Several companies

An account can belong to several companies, with a role in each. An invitation sent to the address of an existing account adds the company to it, once the person signed in. A user can also add a company of their own: it has its own trial and its own subscription.

- a session works in one company. Going to another one gives another token, and the previous one is refused at once
- the browser has one session: the other tabs follow to the new company at their next request, without sending it again there
- the membership is read at each request: a removed member loses this company only. Their account is deleted when it was the last one
- the sign in opens the company that was used last

## Traceability

The audit log of a company says who did what, and can be filtered by author and by date. It has the sign ins, the changes of a second factor, the roles, the companies opened, the exports, and every change of billing data. What concerns the account itself is written in the company that the user opened last. An entry cannot be changed by the API, and keeps the email of its author after their account is deleted.

The actions of the staff are in the journal of the internal administration, but not `npm run db:set-staff`: who has access to the server can give this right.

## Routes

| Route | |
| --- | --- |
| `POST /auth/login` | `{ accessToken }` or `{ secondFactorToken }` |
| `POST /auth/login/second-factor` | `{ secondFactorToken, code }` |
| `POST /account/two-factor/setup` | `{ currentPassword }`, answers `{ secret, url }` for the application |
| `POST /account/two-factor/confirm` | `{ code }`, answers `{ recoveryCodes }` |
| `POST /account/two-factor/recovery-codes`, `/disable` | `{ currentPassword, code }` |
| `GET /account/workspaces`, `POST /account/workspaces` | the companies of the user, adds one: `{ companyName, defaultCurrency }` |
| `POST /account/workspaces/:id/open` | answers the token of this company |
| `POST /account/invitations/accept` | `{ token }`, for somebody signed in |
| `GET /workspace/security`, `PUT /workspace/security` | `{ requiresTwoFactor }` |
| `PATCH /team/members/:id/role` | `{ role, extraPermissions }` |

## Deployment

The migrations copy the role and the ownership of each user to a membership, and no account is lost. Everybody has to sign in again.

The last one renames `User.password` to `passwordHash`. From then on, **no version older than the memberships can sign anybody in**. During a deploy, that is the time for the new version to start: whoever is signed in goes on working, a new sign-in waits. If the new version does not start, see [production-deployment.md](production-deployment.md#rollback).

## Terms Of Service

Whoever opens a company accepts the terms for it: at the sign-up, and for each company added later. `TermsAcceptance` keeps the company, the person and their address, the version and the time, even once the account is deleted. It is written once: PostgreSQL refuses to change it. The audit log says it too, and the archive of the company contains it.

- The version is `TERMS_VERSION`, in `src/terms/terms.ts` and in the dashboard next to the text (`src/features/legal/documents.ts`). Change both with the text. The API refuses another version than its own, so nobody accepts a text that was not on the screen.
- A company that has not accepted the current version sees a banner, for those who manage it (`GET` and `POST /workspace/terms`). Nothing is blocked meanwhile: whether it should be, and after what notice, is a decision for the contract.
- Deploy the API and the dashboard together: between the two, a sign-up is refused.
- The text is still a draft. A lawyer has to complete it before the first sale. The version then changes, and the companies are asked again.

## Rollback

An older version runs on the migrated database, but it knows one role per user, as it was on the day of the migration, and neither the second factor, the closed companies, nor the companies that somebody left. Left to itself, it would give all of that back. So:

- **by default it lets nobody in.** It does not find the passwords any more, and it refuses the sessions opened by this version, whose signing key is derived from `JWT_SECRET`
- `prisma/rollback/older-version-sign-in-open.sql` lets in, on purpose, those who get nothing more than here
- `prisma/rollback/older-version-sign-in-close.sql` shuts it again, before this version comes back

| User | With the older version |
| --- | --- |
| Admin of an open company | Admin, of the company opened last |
| `BILLING`, `ACCOUNTANT`, `USER` | Reads only |
| `SUPPORT` | Cannot sign in: that version shows the totals of the company to everybody. Unless they were given `reports.read` |
| Second factor turned on, or required by the company | Cannot sign in: a password alone would be enough |
| Member of closed companies only, or of none any more | Cannot sign in |
| Member of several companies | The first one that fits. Only one is visible |

A new password does not get around it: the database refuses one for an account that cannot sign in. What the older version changes, a password, a role, a member, a new company, is written for this version too. It cannot take the rights of an owner, nor delete somebody who belongs to several companies: these requests fail with a `500`.

**When a rollback is not the answer.** The script ends with the companies that no admin can use meanwhile. They cannot work until this version is back, and turning off their second factor to let them in is not an option. Fix forward instead when it lists a company that has to work, or in the other cases of [production-deployment.md](production-deployment.md#when-to-fix-forward).

These rules are tested on PostgreSQL with the queries of the older version (`older-version-access.e2e-spec.ts`).
