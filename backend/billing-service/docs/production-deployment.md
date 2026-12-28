# Production Deployment

How to release a version, check it, and go back. Rehearse it on a copy of the production database first: steps 1 to 6 are the same there.

Every step that changes something is done by hand, by a person, in the dashboards of the hosting providers.

## What A Merge Triggers Today

| Service | On a commit to `main` | Source |
| --- | --- | --- |
| Vercel (dashboard) | Deploys to production at once | The GitHub deployments of the repository |
| Render (API) | Deploys if Auto-Deploy is on, then applies the migrations, because the start command is `npx prisma migrate deploy && npm run start:prod` | The backend README. The real setting has to be read in Render |

Both would start together, and the new dashboard does not work with the old API. **Do not merge anything into `main` before the next section is done.**

## Take Control Of The Automatic Deploys

Goal: `main` receives the finished work, and only the `production` branch reaches production. Once, in this order:

1. Render, service settings: write down the current branch, the start command, and the instance type. Set **Auto-Deploy** to **Off**.
2. Create the branch `production` from the commit in production today, `e171885`.
3. Vercel, Settings, Environments, Production, Branch Tracking: replace `main` by `production`. The live version stays as it is until the next commit on that branch.
4. Render: link the service to `production`. If this starts a deploy, it is the same commit as today.
5. GitHub, branch protection of `main` and `production`: pull request required, checks `test`, `frontend` and `browser` required, no force-push.
6. **Prove it** with a pull request that only changes a README. After its merge into `main`, this must still show `e171885`, and Render must show no new deploy:

   ```bash
   gh api "repos/yacNLP/billing-platform/deployments?environment=Production&per_page=1" --jq '.[0].sha'
   ```

Check as well in Vercel that `NEXT_PUBLIC_API_BASE_URL` does not point the Preview environment to the production API.

Do not rely on these alone:

- `git.deploymentEnabled` in `vercel.json`: its effect on the commit that adds it is not documented
- `[skip render]` in a commit message: one forgotten message is enough
- "After CI Checks Pass" on Render: it still deploys, only later

## Before The Release

- [ ] The rehearsal below succeeded with the same commit
- [ ] CI is green on that commit
- [ ] Node.js 24 is selected in Vercel (Settings, General) and in Render (`NODE_VERSION`), or `.nvmrc` is honored
- [ ] Nobody runs a billing job during the release. `BILLING_JOBS_ENABLED` is absent or `false`
- [ ] `TRUST_PROXY_HOPS`, `FRONTEND_URL`, `CORS_ORIGIN` and `EMAIL_MODE` are set. See [operations.md](operations.md#required-production-environment)
- [ ] The dashboard and the API are on the same site for the browser. See [Sessions And Cookies](operations.md#sessions-and-cookies). Without it, users are signed out at each reload
- [ ] The companies to complete are told: after the release, no renewal of theirs is billed before that. `scripts/check-production.sh` lists them, with their customers, as `REVIEW` findings (`company to complete`, `customer to complete`)
- [ ] The users know that they will have to sign in again once
- [ ] The person who releases has access to Neon, Render, and Vercel, and `psql`

## Release

Use the **direct** connection string of Neon for `psql`, not the pooled one.

What the check blocks on, on the schema in production and on each later one: a failed migration, a missing unique index, data linked to another company, an open company without an admin, amounts that contradict the status, the payments, the refunds or the credit notes, a suspension that contradicts its subscription, and a rollback guard with less than its four triggers. Paying more than what remains after a credit note is allowed: it is a `REVIEW` finding, money to give back.

1. **Check the database.** Writes nothing, and shows ids and totals only:

   ```bash
   scripts/check-production.sh before.txt; echo "exit code: $?"
   ```

   It exits with `0` when nothing blocks. With anything else, stop there: `3` is a `BLOCKING` finding, or a check that could not finish. Do not replace the script by `psql … | tee`: a pipe gives the exit code of `tee`, always `0`, unless `set -o pipefail` is on.
2. **Back up.** Create a Neon branch from the current state, named after the date and the commit in production. Write down the time in UTC.
3. **Deploy the API.** Render, Manual Deploy, Deploy a specific commit. Its start applies the migrations. Follow the log until `All migrations have been successfully applied.`
4. **Verify the API.**

   ```bash
   curl --fail https://<api-domain>/readyz
   scripts/check-production.sh after.txt; echo "exit code: $?"
   diff before.txt after.txt
   ```

   Only the time, the size, the migrations, and what users did in between may differ. From the migrations until the new version answers, nobody can sign in, on purpose. The dashboard in production is still the old one: check that it signs in and lists the invoices. It signs its users out every 15 minutes until step 6.
5. **Install the rollback guard.** It refuses the wrong writes of the older version, and changes nothing for this one:

   ```bash
   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f prisma/rollback/billing-guard-install.sql
   ```

6. **Deploy the dashboard.** Merge `main` into `production` through a pull request. Vercel deploys it.
7. **Verify the dashboard**, read-only: sign in as an admin and as a read-only user, open the dashboard, a customer, a subscription, an invoice and its PDF, the action center, and the renewal dry run.
8. **Watch** the logs of the API for 30 minutes: no `500`, no `billing guard` message.
9. **Settle the `REVIEW` findings** in the action center. The scheduled jobs stay disabled until this is done.

Stop and go back if the migrations fail, if `/readyz` fails for 5 minutes, if a volume or a total changed for no reason, or if sign-in fails.

## Rollback

Take the first line that fits. The migrations stay: an older version starts on the migrated database, but signs nobody in until step 5 below. That is on purpose: see [access-and-security.md](access-and-security.md#rollback).

| Situation | Action |
| --- | --- |
| Only the dashboard is wrong | Vercel, Instant Rollback. The previous dashboard works with the new API |
| A migration failed | The previous API is still running, since the new one did not start. Do not retry: read the error, then `npx prisma migrate resolve --rolled-back <migration>` once the cause is fixed |
| The migrations passed, and the new API does not start | The previous API still runs, for those already signed in. Nobody else can sign in: fix the start if it takes minutes, else follow the steps below |
| The API is wrong | Read [When To Fix Forward](#when-to-fix-forward) first, then follow the steps below |
| Data was damaged | Stop the API. Restore from the Neon branch of step 2 into a **new** branch, compare with `scripts/check-production.sh`, then change `DATABASE_URL`. Everything written since the backup is lost, **revoked rights, closed companies and second factors included**: list them before, and apply them again before anybody signs in |

To start the older version:

1. Roll the dashboard back, because it needs the new API.
2. Stop the API. Nothing below is safe while it runs.
3. Change `JWT_SECRET`. A session that the older version opened before the release would otherwise go on for up to an hour, with the role of that time.
4. Run the billing scripts, explained in [Rollback Of The Suspensions](operations.md#rollback-of-the-suspensions):

   ```bash
   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f prisma/rollback/billing-guard-install.sql
   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f prisma/rollback/suspended-subscriptions-down.sql
   ```

5. Let in those who get no more rights than today, and read who is left out. **Stop here if a company that has to work is in the list**, and fix forward:

   ```bash
   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f prisma/rollback/older-version-sign-in-open.sql
   ```

6. Render, Rollback to `e171885`. Keep the scheduled jobs disabled.
7. Tell the users who are left out. Do not turn off their second factor, nor open a closed company, to let them in.
8. Check that Auto-Deploy is still off on Render, and revert the merge on `production`. Do not delete migration files from the repository.

To come back:

1. Stop the API.
2. Run `older-version-sign-in-close.sql`, then `suspended-subscriptions-up.sql`. `scripts/check-production.sh` blocks as long as the first one is missing.
3. Deploy the fixed version, then the dashboard, as in a release.

Only `e171885` was tried. The versions in between, on the development branches, were never released, and are not a target.

### When To Fix Forward

The older version is not a safe place to go back to when one of these is true:

- step 5 lists a company that has to work: its admins use the second factor, or it requires it
- people work in several companies, or with roles that become read-only: `BILLING` cannot bill any more
- a one-off invoice was issued: that version expects a subscription behind each invoice, and its lists of invoices fail
- a company chose a VAT regime: the guard refuses all its invoices meanwhile
- customers pay online: that version ignores what Stripe announces, so an invoice paid on a page still open looks due
- invoices are exchanged with an e-invoicing platform, or customers use the portal: nothing is sent, followed, nor shown

Then, with the API stopped, it is a maintenance:

1. Stop the API on Render, and tell the users. Nothing is lost: customers cannot pay, Stripe sends its events again for some days, and the jobs catch up. If only one feature is wrong and it can be turned off by its settings, do that instead of stopping everything.
2. Create a Neon branch, to look for the cause without touching production.
3. Fix it from the commit in production, with a test that fails without the fix, and nothing else in the change. A wrong migration is corrected by a new one, never edited.
4. Try it on the Neon branch: migrations, `scripts/check-production.sh`, sign-in.
5. Deploy it as a release, from step 1.

## Rehearsal On Neon

Not done yet. It needs a dedicated Neon branch, never the connection string of production.

1. Create a Neon branch from production, and run `scripts/check-production.sh` on it.
2. Start the commit in production against it, locally, with `EMAIL_MODE=noop` and `BILLING_JOBS_ENABLED=false`. A copy contains real email addresses.
3. Do steps 1 to 5 of the release, and measure how long the migrations take.
4. Run the renewal **dry run**, and compare it with the catch-ups that the check reports.
5. Do the rollback, start the older version, sign in with a removed user, a closed company and an account with the second factor (all refused), then come back.
6. Delete the Neon branch: it contains personal data.

The same sequence was run on a local PostgreSQL 16 with made-up data: check, migrations, guard, check, the rollback scripts, then the older commit itself, started on that database. Neon itself, Render, and Vercel were not touched.
