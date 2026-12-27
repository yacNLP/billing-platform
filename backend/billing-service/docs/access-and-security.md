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

The migrations copy the role and the ownership of each user to a membership. Nobody is signed out, and no column is removed.

Between the migrations and the start of the new version, the old one still runs. An account that it creates has no membership, and cannot sign in. Once the new version runs, this statement adds what is missing. It can be run again without effect:

```sql
INSERT INTO "Membership" ("tenantId", "userId", "role", "isOwner", "createdAt")
SELECT u."tenantId", u."id", u."role",
       u."isOwner" AND NOT EXISTS (
         SELECT 1 FROM "Membership" m WHERE m."tenantId" = u."tenantId" AND m."isOwner"),
       u."createdAt"
FROM "User" u
WHERE NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u."id")
ON CONFLICT DO NOTHING;
```

**Rollback.** The previous version starts on the migrated database, but it reads the role as it was on the day of the migration, and knows nothing of what was added since:

- it does not ask for the second factor
- an account created since has the `USER` role, and a company created since has no admin
- a role changed since comes back to the old one: **somebody who lost their rights finds them again**
- each user only sees the company that they used last

So prefer a fix to a rollback once people use this version. If it cannot be avoided, copy the roles of the memberships back first. The previous version does not know the new roles: they become read-only.

```sql
UPDATE "User" u
SET "role" = CASE WHEN m."role" = 'ADMIN' THEN 'ADMIN' ELSE 'USER' END::"Role",
    "isOwner" = m."isOwner"
FROM "Membership" m
WHERE m."userId" = u."id" AND m."tenantId" = u."tenantId";
```
