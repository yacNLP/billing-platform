import type { INestApplication } from '@nestjs/common';
import type { Subscription } from '@prisma/client';
import { execFileSync } from 'child_process';
import type { Server } from 'http';
import { join } from 'path';
import { PrismaService } from '../../src/prisma.service';
import {
  firstPeriod,
  periodsStartedBefore,
} from '../../src/subscriptions/billing-period';
import { createE2eApp } from '../utils/e2e-app';
import { chooseVat } from '../utils/e2e-legal';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';

jest.setTimeout(60_000);

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

function runSql(file: string): void {
  execFileSync('npx', [
    'prisma',
    'db',
    'execute',
    '--schema',
    'prisma/schema.prisma',
    '--file',
    join('prisma/rollback', file),
  ]);
}

/** Protects the data while a version without the suspensions runs. */
describe('Billing guard e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    await app.listen(0);
    prisma = app.get(PrismaService);
    runSql('billing-guard-install.sql');
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
  });

  afterAll(async () => {
    runSql('billing-guard-remove.sql');
    await app.close();
  });

  const find = (id: number) =>
    prisma.subscription.findUniqueOrThrow({ where: { id } });

  function createInvoice(
    client: Pick<PrismaService, 'invoice'>,
    subscription: Subscription,
    periodStart: Date,
    periodEnd: Date,
  ) {
    return client.invoice.create({
      data: {
        tenantId: subscription.tenantId,
        subscriptionId: subscription.id,
        customerId: subscription.customerId,
        invoiceNumber: `OLD-${subscription.id}-${periodStart.getTime()}`,
        currency: 'EUR',
        amountDue: 1000,
        periodStart,
        periodEnd,
        issuedAt: new Date(),
        dueAt: new Date(),
      },
    });
  }

  /** The writes of the renewal of the older versions. */
  async function renewAsOlderVersion(
    subscription: Subscription,
    periodEnd: Date,
  ) {
    const periodStart = subscription.currentPeriodEnd;
    const setRegime = (vatRegime: 'EXEMPT' | null) =>
      prisma.tenantSettings.update({
        where: { tenantId: subscription.tenantId },
        data: { vatRegime },
      });
    // They do not know the VAT: the guard stops them once a regime is chosen.
    await setRegime(null);

    try {
      await prisma.$transaction(async (tx) => {
        await tx.subscription.update({
          where: { id: subscription.id },
          data: {
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            status: 'ACTIVE',
          },
        });
        await createInvoice(tx, subscription, periodStart, periodEnd);
      });
    } finally {
      await setRegime('EXEMPT');
    }
  }

  // What the older versions read as "this period is already billed".
  const DUPLICATE_PERIOD = {
    code: 'P2002',
    meta: {
      target: ['tenantId', 'subscriptionId', 'periodStart', 'periodEnd'],
    },
  };

  async function suspend(id: number, effectiveAt: string): Promise<void> {
    const res = await workspace.admin
      .get(`/subscriptions/${id}/suspension-preview?effectiveAt=${effectiveAt}`)
      .expect(200);
    const { confirmation } = res.body as { confirmation: string };
    await workspace.admin
      .patch(`/subscriptions/${id}/suspend`, { effectiveAt, confirmation })
      .expect(200);
  }

  async function monthEndSubscription(): Promise<Subscription> {
    const { id } = await workspace.subscribe(await workspace.plan(), {
      startDate: '2026-01-31T00:00:00.000Z',
    });

    return find(id);
  }

  it('refuses a renewal that moves the billing day, and only this one', async () => {
    const subscription = await monthEndSubscription();
    expect(subscription.currentPeriodEnd.toISOString()).toBe(
      '2026-02-28T00:00:00.000Z',
    );

    await expect(
      renewAsOlderVersion(subscription, new Date('2026-03-28T00:00:00.000Z')),
    ).rejects.toMatchObject(DUPLICATE_PERIOD);
    expect(await find(subscription.id)).toEqual(subscription);

    await renewAsOlderVersion(
      subscription,
      new Date('2026-03-31T00:00:00.000Z'),
    );
    expect(await workspace.invoices(subscription.id)).toHaveLength(2);
  });

  it('refuses it as well when no invoice is issued with it', async () => {
    const subscription = await monthEndSubscription();

    await expect(
      prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          currentPeriodStart: subscription.currentPeriodEnd,
          currentPeriodEnd: new Date('2026-03-28T00:00:00.000Z'),
        },
      }),
    ).rejects.toThrow('billing guard');
    expect(await find(subscription.id)).toEqual(subscription);
  });

  it('refuses to bill a trial, but not the period after it', async () => {
    const created = await workspace.subscribe(
      await workspace.plan({ trialDays: 10 }),
      { startDate: daysAgo(12) },
    );
    const trial = await find(created.id);

    await expect(
      createInvoice(
        prisma,
        trial,
        trial.currentPeriodStart,
        trial.currentPeriodEnd,
      ),
    ).rejects.toMatchObject(DUPLICATE_PERIOD);

    await workspace.runJob('renew-due-subscriptions');
    expect(await workspace.invoices(trial.id)).toHaveLength(1);
  });

  it('refuses to renew, reactivate or bill a suspended subscription', async () => {
    const { id } = await workspace.subscribe(await workspace.plan(), {
      startDate: daysAgo(40),
    });
    await workspace.runJob('renew-due-subscriptions');
    await suspend(id, daysAgo(2));
    // What suspended-subscriptions-down.sql does.
    await prisma.subscription.update({
      where: { id },
      data: { status: 'PAST_DUE' },
    });
    const suspended = await find(id);
    const { periodStart, periodEnd } = firstPeriod(
      suspended,
      suspended.currentPeriodEnd,
    );

    await expect(
      renewAsOlderVersion(suspended, periodEnd),
    ).rejects.toMatchObject(DUPLICATE_PERIOD);
    await expect(
      createInvoice(prisma, suspended, periodStart, periodEnd),
    ).rejects.toMatchObject(DUPLICATE_PERIOD);
    await expect(
      prisma.subscription.update({ where: { id }, data: { status: 'ACTIVE' } }),
    ).rejects.toThrow('billing guard');
    expect(await find(id)).toEqual(suspended);
  });

  it('refuses what a version without the VAT and the credit notes would write', async () => {
    await chooseVat(workspace);
    const { id } = await workspace.subscribe(await workspace.plan());
    const subscription = await find(id);
    const next = new Date(subscription.currentPeriodEnd.getTime() + DAY_MS);

    await expect(
      createInvoice(prisma, subscription, subscription.currentPeriodEnd, next),
    ).rejects.toMatchObject(DUPLICATE_PERIOD);

    const invoice = await prisma.invoice.findFirstOrThrow({
      where: { subscriptionId: id },
    });
    const update = (data: object) =>
      prisma.invoice.update({ where: { id: invoice.id }, data });
    await expect(update({ status: 'VOID' })).rejects.toThrow(
      'void without a credit note',
    );

    await workspace.admin
      .post('/payments', {
        invoiceId: invoice.id,
        amount: 100,
        currency: 'EUR',
        status: 'SUCCESS',
        paidAt: new Date().toISOString(),
        remainingAfter: invoice.amountDue - 100,
      })
      .expect(201);
    await expect(
      update({ status: 'PAID', amountPaid: invoice.amountDue }),
    ).rejects.toThrow('already partly settled');

    // The current version still settles it, then corrects it.
    await workspace.admin.patch(`/invoices/${invoice.id}/paid`).expect(200);
    await workspace.admin
      .post(`/invoices/${invoice.id}/credit-notes`, {
        reason: 'Correction',
        remainingAfter: -invoice.amountDue,
      })
      .expect(201);
  });

  it('refuses to ignore a quantity, a discount or a waiting change', async () => {
    const planId = await workspace.plan();
    const schedule = async (id: number) => {
      const query = 'when=NEXT_PERIOD&quantity=3';
      const res = await workspace.admin
        .get(`/subscriptions/${id}/changes/preview?${query}`)
        .expect(200);
      const { confirmation } = res.body as { confirmation: string };
      await workspace.admin
        .post(`/subscriptions/${id}/changes`, {
          when: 'NEXT_PERIOD',
          quantity: 3,
          confirmation,
        })
        .expect(200);
    };
    const terms = [
      { quantity: 2 },
      { discount: { rate: 1000 } },
      { change: true },
    ];

    for (const { change, ...dto } of terms) {
      const { id } = await workspace.subscribe(planId, {
        startDate: daysAgo(35),
        ...dto,
      });

      if (change) {
        await workspace.runJob('renew-due-subscriptions');
        await schedule(id);
      }

      const subscription = await find(id);
      const { periodEnd } = firstPeriod(
        subscription,
        subscription.currentPeriodEnd,
      );
      await expect(
        renewAsOlderVersion(subscription, periodEnd),
      ).rejects.toMatchObject(DUPLICATE_PERIOD);
      expect(await find(id)).toEqual(subscription);
    }
  });

  it('computes the same periods as the application', async () => {
    const cases: {
      start: Date;
      anchor: Date;
      unit: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
      count: number;
    }[] = [];

    for (const unit of ['DAY', 'WEEK', 'MONTH', 'YEAR'] as const) {
      for (const count of [1, 2, 3, 6, 11, 12, 13]) {
        // Every day of a leap year and of the next one.
        for (let day = 0; day < 731; day += 1) {
          const start = new Date(Date.UTC(2028, 0, 1 + day, 13, 5, 7, 89));
          cases.push({ unit, count, start, anchor: start });
        }
        for (const [month, day] of [
          [1, 28],
          [1, 29],
          [3, 30],
          [10, 30],
        ]) {
          for (const anchorDay of [1, 28, 29, 30, 31]) {
            cases.push({
              unit,
              count,
              start: new Date(Date.UTC(2028, month, day)),
              anchor: new Date(Date.UTC(2028, 0, anchorDay)),
            });
          }
        }
      }
    }

    const rows = await prisma.$queryRawUnsafe<{ end: Date }[]>(
      `SELECT billing_guard_period_end(
         (c->>'start')::timestamp, (c->>'anchor')::timestamp,
         c->>'unit', (c->>'count')::int
       ) AS "end"
       FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS list(c, position)
       ORDER BY position`,
      JSON.stringify(
        cases.map((c) => ({
          ...c,
          start: c.start.toISOString().slice(0, -1),
          anchor: c.anchor.toISOString().slice(0, -1),
        })),
      ),
    );

    const expected = cases.map(
      ({ start, anchor, unit, count }) =>
        periodsStartedBefore(
          {
            intervalSnapshot: unit,
            intervalCountSnapshot: count,
            startDate: anchor,
            trialEnd: null,
            billingAnchor: null,
            currentPeriodEnd: start,
          },
          new Date(start.getTime() + 1),
          1,
        )[0].periodEnd,
    );
    expect(rows.map(({ end }) => end)).toEqual(expected);
  });
});
