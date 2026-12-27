import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { MrrSnapshotsService } from '../../src/analytics/mrr-snapshots.service';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';
import { runScheduledJobs } from '../utils/e2e-jobs';

type Summary = {
  activeSubscriptions: number;
  upcomingSubscriptions: number;
  estimatedMrr: number;
  subscriptionsByPlan: unknown[];
};

const inDays = (days: number) => new Date(Date.now() + days * DAY_MS);

// A scheduled run bills every company of the database, not only this one.
jest.setTimeout(60_000);

describe('Upcoming subscriptions e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
  });

  afterAll(async () => {
    await app.close();
  });

  const summary = async () =>
    (await workspace.admin.get('/analytics/summary').expect(200))
      .body as Summary;

  /** As if the start date had come. */
  async function startDaysAgo(id: number, days: number): Promise<void> {
    const { startDate, currentPeriodEnd } =
      await prisma.subscription.findUniqueOrThrow({ where: { id } });
    const shift = startDate.getTime() - inDays(-days).getTime();

    await prisma.subscription.update({
      where: { id },
      data: {
        startDate: inDays(-days),
        currentPeriodStart: inDays(-days),
        currentPeriodEnd: new Date(currentPeriodEnd.getTime() - shift),
      },
    });
  }

  it('is neither billed nor counted before its start, then billed once', async () => {
    const { id } = await workspace.subscribe(await workspace.plan(), {
      startDate: inDays(10).toISOString(),
    });

    expect(await workspace.subscription(id)).toMatchObject({
      isUpcoming: true,
    });
    await workspace.runJob('generate-due-invoices');
    await workspace.runJob('renew-due-subscriptions');
    expect(await workspace.invoices(id)).toHaveLength(0);
    expect(await summary()).toMatchObject({
      activeSubscriptions: 0,
      upcomingSubscriptions: 1,
      estimatedMrr: 0,
      subscriptionsByPlan: [],
    });

    await startDaysAgo(id, 1);
    expect((await workspace.runJob('generate-due-invoices')).updated).toBe(1);
    expect((await workspace.runJob('generate-due-invoices')).updated).toBe(0);
    expect(await workspace.invoices(id)).toHaveLength(1);
    expect(await summary()).toMatchObject({
      activeSubscriptions: 1,
      upcomingSubscriptions: 0,
      estimatedMrr: 1000,
    });
  });

  it('never loses its first period, even when the jobs run late', async () => {
    const { id } = await workspace.subscribe(await workspace.plan(), {
      startDate: inDays(10).toISOString(),
    });
    await startDaysAgo(id, 40);

    // Renewing first would skip the invoice of the first period.
    const body: unknown = (
      await workspace.admin
        .get('/admin/jobs/renew-due-subscriptions/preview')
        .expect(200)
    ).body;
    expect(body).toMatchObject({
      items: [
        {
          subscriptionId: id,
          error:
            'The current period is not billed: generate the due invoices first',
        },
      ],
    });
    expect(await workspace.runJob('renew-due-subscriptions')).toMatchObject({
      updated: 0,
      failed: 1,
    });

    await runScheduledJobs(app);
    const invoices = await workspace.invoices(id);
    expect(invoices).toHaveLength(2);
    expect(invoices[1].periodStart).toBe(invoices[0].periodEnd);
  });

  it('can be canceled before its start, without any invoice', async () => {
    const { id } = await workspace.subscribe(await workspace.plan(), {
      startDate: inDays(10).toISOString(),
    });

    await workspace.admin
      .patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: false })
      .expect(200);
    await startDaysAgo(id, 1);
    await workspace.runJob('generate-due-invoices');

    expect(await workspace.subscription(id)).toMatchObject({
      status: 'CANCELED',
    });
    expect(await workspace.invoices(id)).toHaveLength(0);
  });

  it('undoes a scheduled cancellation, until the last period is over', async () => {
    const { id } = await workspace.subscribe(await workspace.plan());
    const undo = () =>
      workspace.admin.patch(`/subscriptions/${id}/undo-cancellation`, {});

    await workspace.admin
      .patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: true })
      .expect(200);
    await undo().expect(200);
    // Sent twice.
    const body: unknown = (await undo().expect(200)).body;
    expect(body).toMatchObject({
      cancelAtPeriodEnd: false,
      canceledAt: null,
      status: 'ACTIVE',
    });
    const entries = await prisma.auditLog.count({
      where: { entityId: id, action: 'subscription.cancellation_undone' },
    });
    expect(entries).toBe(1);

    await prisma.subscription.update({
      where: { id },
      data: { cancelAtPeriodEnd: true, currentPeriodEnd: inDays(-1) },
    });
    await undo().expect(409);
    await workspace.admin
      .patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: false })
      .expect(200);
    await undo().expect(409);

    const outsider = await TestWorkspace.create(app.getHttpServer() as Server);
    await outsider.admin
      .patch(`/subscriptions/${id}/undo-cancellation`, {})
      .expect(404);
    const member = await workspace.addMember('USER');
    const user = await workspace.loginAs(member.email);
    await user.patch(`/subscriptions/${id}/undo-cancellation`, {}).expect(403);
  });

  it('keeps one MRR per day and currency, even without revenue', async () => {
    const { tenantId } = await prisma.user.findUniqueOrThrow({
      where: { email: workspace.email },
    });
    const record = (now?: Date) =>
      new MrrSnapshotsService(prisma, {
        getTenantId: () => tenantId,
      } as never).recordToday(now);
    const snapshots = () =>
      prisma.mrrSnapshot.findMany({
        where: { tenantId },
        orderBy: [{ day: 'asc' }, { currency: 'asc' }],
        select: { day: true, currency: true, activeMrr: true },
      });

    await record(inDays(-1));
    await workspace.subscribe(await workspace.plan());
    await record();
    await workspace.subscribe(await workspace.plan({ amount: 500 }));
    await record();

    const day = (date: Date) => new Date(date.toISOString().slice(0, 10));
    expect(await snapshots()).toEqual([
      { day: day(inDays(-1)), currency: 'EUR', activeMrr: 0 },
      { day: day(new Date()), currency: 'EUR', activeMrr: 1500 },
    ]);
  });
});
