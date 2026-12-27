import { spawnSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PrismaService } from '../../src/prisma.service';
import { TestWorkspace } from '../utils/e2e-billing';
import {
  copyDatabase,
  databaseUrl,
  dropDatabase,
  migrate,
  psql,
  sql,
  withAppOn,
} from '../utils/scratch-database';

jest.setTimeout(120_000);

const VALID = `check_valid_${process.pid}`;
const COPY = `check_copy_${process.pid}`;
const CHECK = 'prisma/checks/production-check.sql';
const GUARD = 'prisma/rollback/billing-guard-install.sql';

type Finding = { severity: string; ids: string };

/** Runs the script, and reads its table of findings. */
function check(name: string) {
  const { status, stderr, stdout } = psql(name, '-f', CHECK);
  const findings: Record<string, Finding> = {};

  for (const line of stdout.split('\n')) {
    const [severity, label, , ids] = line.split('|').map((part) => part.trim());

    if (['BLOCKING', 'REVIEW', 'INFO'].includes(severity)) {
      findings[label] = { severity, ids };
    }
  }

  return { status, stdout, stderr, findings };
}

const blocking = ({ findings }: ReturnType<typeof check>) =>
  Object.keys(findings).filter(
    (label) => findings[label].severity === 'BLOCKING',
  );

describe('Production check e2e', () => {
  const ids: Record<string, number> = {};

  /** Everything that the application lets a company do, by its own API. */
  beforeAll(async () => {
    dropDatabase(VALID);
    await withAppOn(VALID, async ({ app, server }) => {
      const prisma = app.get(PrismaService);
      const workspace = await TestWorkspace.create(server);
      const { admin } = workspace;
      const planId = await workspace.plan({ amount: 10_000 });
      const bill = async () => {
        const { id } = await workspace.subscribe(planId);
        return (await workspace.invoices(id))[0];
      };
      const pay = async (id: number, amount: number, remainingAfter = 0) => {
        const res = await admin
          .post('/payments', {
            invoiceId: id,
            status: 'SUCCESS',
            amount,
            currency: 'EUR',
            paidAt: new Date().toISOString(),
            remainingAfter,
          })
          .expect(201);
        return (res.body as { id: number }).id;
      };
      const credit = async (id: number, amount: number, remainingAfter = 0) => {
        const line = await prisma.invoiceLine.findFirstOrThrow({
          where: { invoiceId: id },
        });
        await admin
          .post(`/invoices/${id}/credit-notes`, {
            reason: 'Geste commercial',
            lines: [{ invoiceLineId: line.id, amount }],
            remainingAfter,
          })
          .expect(201);
      };
      const refund = async (id: number, amount: number, remainingAfter = 0) => {
        const res = await admin
          .post(`/invoices/${id}/refunds`, {
            amount,
            reason: 'Trop-perçu',
            refundedAt: new Date().toISOString(),
            remainingAfter,
          })
          .expect(201);
        return res.body as { refunds: { id: number }[] };
      };

      const paid = await bill();
      await pay(paid.id, 10_000);
      ids.paid = paid.id;

      const credited = await bill();
      await credit(credited.id, 2000, 8000);
      await pay(credited.id, 8000);
      ids.credited = credited.id;

      // Paid in full, then credited: 20 € to give back.
      const toRefund = await bill();
      await pay(toRefund.id, 10_000);
      await credit(toRefund.id, 2000, -2000);
      ids.toRefund = toRefund.id;

      const refunded = await bill();
      await pay(refunded.id, 10_000);
      await credit(refunded.id, 2000, -2000);
      await refund(refunded.id, 2000);
      ids.refunded = refunded.id;

      const partial = await bill();
      await pay(partial.id, 3000, 7000);
      ids.partial = partial.id;

      const canceled = await bill();
      const payment = await pay(canceled.id, 10_000);
      await admin
        .patch(`/payments/${payment}/cancel`, { reason: 'Rejet bancaire' })
        .expect(200);
      await pay(canceled.id, 10_000);
      ids.canceled = canceled.id;

      const voided = await bill();
      await admin.patch(`/invoices/${voided.id}/void`).expect(200);
      ids.voided = voided.id;

      // A change inside a period adds an invoice for days already billed.
      const productId = await workspace.product();
      const small = await workspace.plan({ productId, amount: 1000 });
      const big = await workspace.plan({ productId, amount: 3000 });
      const changed = await workspace.subscribe(small);
      const change = `/subscriptions/${changed.id}/changes`;
      const preview = await admin
        .get(`${change}/preview?when=NOW&planId=${big}`)
        .expect(200);
      await admin
        .post(change, {
          when: 'NOW',
          planId: big,
          confirmation: (preview.body as { confirmation: string }).confirmation,
        })
        .expect(200);
      expect(await workspace.invoices(changed.id)).toHaveLength(2);
      ids.changed = changed.id;

      // The same customer, for another product.
      await workspace.subscribe(planId, { customerId: changed.customerId });

      const closed = await TestWorkspace.create(server);
      const late = await closed.subscribe(await closed.plan());
      await prisma.$executeRaw`
        UPDATE "Subscription" SET
          "startDate" = "startDate" - interval '4 months',
          "currentPeriodStart" = "currentPeriodStart" - interval '4 months',
          "currentPeriodEnd" = "currentPeriodEnd" - interval '4 months'
        WHERE "id" = ${late.id}`;
      const settings = await closed.admin.get('/tenant-settings').expect(200);
      await closed.admin
        .post('/workspace/close', {
          companyName: (settings.body as { companyName: string }).companyName,
          currentPassword: 'password123',
        })
        .expect(204);
      ids.closed = late.tenantId;
      ids.tenant = changed.tenantId;
    });
  });

  afterAll(() => {
    dropDatabase(COPY);
    dropDatabase(VALID);
  });

  it('accepts what the application writes, and only asks for real decisions', () => {
    const result = check(VALID);

    expect(blocking(result)).toEqual([]);
    expect(result.status).toBe(0);
    expect(result.findings).toEqual({
      'more received than owed, to give back': {
        severity: 'REVIEW',
        ids: String(ids.toRefund),
      },
      'invoice partially paid': {
        severity: 'REVIEW',
        ids: String(ids.partial),
      },
    });
  });

  it('writes nothing', () => {
    const dump = () =>
      spawnSync('pg_dump', [databaseUrl(VALID).split('?')[0]], {
        encoding: 'utf8',
        maxBuffer: 1e9,
      })
        .stdout.split('\n')
        // A random key of each dump.
        .filter((line) => !/^\\(un)?restrict /.test(line))
        .join('\n');
    const before = dump();
    expect(before).toContain('Membership');

    check(VALID);

    expect(dump()).toBe(before);
  });

  const setPaid = (id: string, amount: number) => () =>
    `UPDATE "Invoice" SET "amountPaid" = ${amount} WHERE "id" = ${ids[id]}`;

  it.each<[string, () => string, string]>([
    [
      'a paid invoice that still asks for money',
      // Without the credit note, 100 were due and 80 paid.
      () => `UPDATE "Invoice" SET "amountCredited" = 0 WHERE "id" = ${ids.credited};
             DELETE FROM "CreditNote" WHERE "invoiceId" = ${ids.credited}`,
      'invoice whose amounts contradict its status',
    ],
    [
      'an open invoice with nothing left to pay',
      () =>
        `UPDATE "Invoice" SET "status" = 'OVERDUE' WHERE "id" = ${ids.paid}`,
      'invoice whose amounts contradict its status',
    ],
    [
      'an amount paid without the payment',
      setPaid('partial', 5000),
      'amount paid that contradicts the payments',
    ],
    [
      'a canceled payment still counted',
      () =>
        `UPDATE "Payment" SET "canceledAt" = now() WHERE "invoiceId" = ${ids.credited}`,
      'amount paid that contradicts the payments',
    ],
    [
      'a refund that is not deducted',
      setPaid('refunded', 10_000),
      'amount paid that contradicts the payments',
    ],
    [
      'a credit without its credit note',
      () => `DELETE FROM "CreditNote" WHERE "invoiceId" = ${ids.toRefund}`,
      'amount credited that contradicts the credit notes',
    ],
    [
      'a refund of another company',
      () => `UPDATE "Refund" SET "tenantId" = ${ids.closed}`,
      'refund or credit note linked to another tenant',
    ],
    [
      'a company without an admin among its members',
      () =>
        `UPDATE "Membership" SET "role" = 'BILLING' WHERE "tenantId" = ${ids.tenant}`,
      'tenant without an admin',
    ],
    [
      'a migration that failed',
      () => `UPDATE _prisma_migrations SET finished_at = NULL
             WHERE migration_name LIKE '%add_roles'`,
      'migration that failed',
    ],
    [
      'a period that could be billed twice',
      () => 'DROP INDEX "Invoice_one_per_period_key"',
      'index of the single invoice per period is missing',
    ],
  ])('blocks on %s', (_, anomaly, label) => {
    copyDatabase(VALID, COPY);
    sql(COPY, anomaly());

    const result = check(COPY);

    expect(blocking(result)).toEqual([label]);
    expect(result.status).toBe(3);
    expect(result.stdout).toContain('RESULT: BLOCKED');
  });

  it('still sees two invoices for the same days', () => {
    copyDatabase(VALID, COPY);
    sql(
      COPY,
      `UPDATE "Invoice" SET "subscriptionChangeId" = NULL,
         "periodStart" = "periodStart" + interval '1 second'
       WHERE "subscriptionChangeId" IS NOT NULL`,
    );

    expect(check(COPY).findings).toHaveProperty([
      'overlapping invoices of a subscription',
    ]);
  });

  describe('Rollback guard', () => {
    it('knows its four triggers', () => {
      copyDatabase(VALID, COPY);
      expect(psql(COPY, '-f', GUARD).status).toBe(0);

      const { status, stdout } = check(COPY);

      expect(status).toBe(0);
      expect(stdout).toContain('Rollback guard: installed, 4 of 4 triggers');
      // The next step of a rollback needs all of them.
      expect(
        psql(COPY, '-f', 'prisma/rollback/suspended-subscriptions-down.sql'),
      ).toMatchObject({ status: 0 });
    });

    it.each([
      [
        'one is missing',
        'DROP TRIGGER billing_guard_check_settlement ON "Invoice"',
      ],
      [
        'one is disabled',
        'ALTER TABLE "Invoice" DISABLE TRIGGER billing_guard_check_settlement',
      ],
    ])('blocks when %s', (_, change) => {
      copyDatabase(VALID, COPY);
      psql(COPY, '-f', GUARD);
      sql(COPY, change);

      const result = check(COPY);

      expect(blocking(result)).toEqual(['rollback guard incomplete']);
      expect(result.status).toBe(3);
      expect(
        psql(COPY, '-f', 'prisma/rollback/suspended-subscriptions-down.sql')
          .status,
      ).toBe(3);
    });
  });

  describe('Command of the release', () => {
    const run = (name: string) => {
      const directory = mkdtempSync(join(tmpdir(), 'check-'));
      const file = join(directory, 'before.txt');

      try {
        const { status, stdout } = spawnSync(
          'scripts/check-production.sh',
          [file],
          {
            encoding: 'utf8',
            // As the application has it, with the parameters of Prisma.
            env: { ...process.env, DATABASE_URL: databaseUrl(name) },
          },
        );
        return { status, stdout, saved: readFileSync(file, 'utf8') };
      } finally {
        rmSync(directory, { recursive: true });
      }
    };

    it('keeps the exit code of the check, and writes what it shows', () => {
      const valid = run(VALID);
      expect(valid.status).toBe(0);
      expect(valid.saved).toBe(valid.stdout);

      copyDatabase(VALID, COPY);
      sql(COPY, setPaid('partial', 5000)());
      const blocked = run(COPY);
      expect(blocked.saved).toContain('RESULT: BLOCKED');
      expect(blocked.status).toBe(3);

      expect(run('no_such_database').status).not.toBe(0);
    });
  });

  // Production runs the first one.
  describe.each([
    ['20260603081707_add_password_reset_tokens'],
    ['20261225090100_add_subscription_suspensions'],
    ['20261227120000_one_live_subscription_per_product'],
    ['20261227150000_add_sessions_invitations_and_emails'],
    ['20261228090000_add_professional_invoicing'],
    ['20270104090000_add_customer_portal'],
  ])('Schema of %s', (migration) => {
    const OLD = `check_old_${process.pid}`;
    const run = (statement = '') => {
      copyDatabase(OLD, COPY);
      if (statement) {
        sql(COPY, statement);
      }
      return check(COPY);
    };

    beforeAll(() => {
      dropDatabase(OLD);
      migrate(OLD, migration);
      sql(OLD, OLDER_DATA);
    });
    afterAll(() => dropDatabase(OLD));

    it('accepts valid data, before and after the later migrations', () => {
      const before = run();
      expect(before.stderr).toBe('');
      expect(blocking(before)).toEqual([]);
      expect(before.status).toBe(0);

      migrate(COPY);

      const after = check(COPY);
      expect(blocking(after)).toEqual([]);
      expect(after.status).toBe(0);
    });

    // Two payments at the same time: that version counts the money once.
    it('only asks to decide on an invoice paid twice', () => {
      const result = run(
        `INSERT INTO "Payment" ("id", "tenantId", "invoiceId", "status", "amount",
           "currency", "paidAt", "updatedAt")
         VALUES (3, 1, 1, 'SUCCESS', 1000, 'EUR', now(), now())`,
      );

      expect(result.findings).toEqual({
        'more received than owed, to give back': {
          severity: 'REVIEW',
          ids: '1',
        },
        // Nobody asked for these details before: told, without blocking.
        'company to complete before its next invoice': {
          severity: 'REVIEW',
          ids: '1',
        },
        'customer to complete before their next invoice': {
          severity: 'REVIEW',
          ids: '1, 2, 3, 4',
        },
      });
      expect(result.status).toBe(0);
    });

    it.each([
      [
        'invoice whose amounts contradict its status',
        `UPDATE "Invoice" SET "status" = 'PAID' WHERE "id" = 3`,
      ],
      [
        'amount paid that contradicts the payments',
        `UPDATE "Payment" SET "amount" = 400 WHERE "id" = 1`,
      ],
      ['tenant without an admin', `UPDATE "User" SET "role" = 'USER'`],
    ])('blocks on: %s', (label, statement) => {
      const result = run(statement);

      expect(blocking(result)).toEqual([label]);
      expect(result.status).toBe(3);
    });
  });
});

/** Written as the version in production writes it. */
const OLDER_DATA = `
  INSERT INTO "Tenant" ("id", "name") VALUES (1, 'T');
  INSERT INTO "User" ("id", "email", "password", "role", "tenantId")
  VALUES (1, 'a@example.com', 'x', 'ADMIN', 1);
  INSERT INTO "Customer" ("id", "tenantId", "name", "email", "updatedAt")
  SELECT n, 1, 'C' || n, n || '@example.com', now() FROM generate_series(1, 4) n;
  INSERT INTO "Product" ("id", "tenantId", "name", "updatedAt") VALUES (1, 1, 'P', now());
  INSERT INTO "Plan" ("id", "tenantId", "productId", "code", "name", "amount",
    "currency", "interval", "intervalCount", "updatedAt")
  VALUES (1, 1, 1, 'PLAN', 'Plan', 1000, 'EUR', 'MONTH', 1, now());
  INSERT INTO "Subscription" ("id", "tenantId", "customerId", "planId", "amountSnapshot",
    "currencySnapshot", "intervalSnapshot", "intervalCountSnapshot", "startDate",
    "currentPeriodStart", "currentPeriodEnd", "updatedAt")
  SELECT n, 1, n, 1, 1000, 'EUR', 'MONTH', 1, now(), now(), now() + interval '1 month', now()
  FROM generate_series(1, 4) n;
  -- Paid with a payment, marked as paid by hand, open, and canceled.
  INSERT INTO "Invoice" ("id", "tenantId", "subscriptionId", "customerId", "invoiceNumber",
    "status", "currency", "amountDue", "amountPaid", "periodStart", "periodEnd",
    "issuedAt", "dueAt", "updatedAt")
  SELECT n, 1, n, n, 'F-' || n, status::"InvoiceStatus", 'EUR', 1000, paid, now(),
    now() + interval '1 month', now(), now() + interval '30 days', now()
  FROM (VALUES (1, 'PAID', 1000), (2, 'PAID', 1000), (3, 'ISSUED', 0), (4, 'VOID', 0))
    AS invoice(n, status, paid);
  INSERT INTO "Payment" ("id", "tenantId", "invoiceId", "status", "amount", "currency", "paidAt", "updatedAt")
  VALUES (1, 1, 1, 'SUCCESS', 1000, 'EUR', now(), now()), (2, 1, 2, 'FAILED', 1000, 'EUR', NULL, now());`;
