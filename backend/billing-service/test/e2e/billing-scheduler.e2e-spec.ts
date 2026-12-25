import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { BillingSchedulerService } from '../../src/admin-jobs/billing-scheduler.service';
import { InvoicesService } from '../../src/invoices/invoices.service';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';

jest.setTimeout(60_000);

describe('Billing scheduler e2e', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    // Concurrent requests need one shared listening server.
    await app.listen(0);
  });

  afterAll(async () => {
    await app.close();
  });

  it('runs the billing jobs of every tenant within its own data', async () => {
    const server = app.getHttpServer() as Server;
    const prisma = app.get(PrismaService);
    const scheduler = app.get(BillingSchedulerService);
    const workspaces = [
      await TestWorkspace.create(server),
      await TestWorkspace.create(server),
    ];
    const subscriptions = await Promise.all(
      workspaces.map(async (workspace) =>
        workspace.subscribe(
          await workspace.plan({ interval: 'DAY', intervalCount: 10 }),
          { startDate: new Date(Date.now() - 15 * DAY_MS).toISOString() },
        ),
      ),
    );
    const auditFilter = {
      tenantId: { in: subscriptions.map(({ tenantId }) => tenantId) },
      action: 'admin_job.run',
    };

    await scheduler.runForAllTenants();

    for (const [index, { id, tenantId }] of subscriptions.entries()) {
      expect(await workspaces[index].invoices(id)).toHaveLength(2);
      expect(
        await prisma.invoice.count({
          where: { subscriptionId: id, tenantId: { not: tenantId } },
        }),
      ).toBe(0);
    }

    const audits = await prisma.auditLog.findMany({ where: auditFilter });
    expect(audits).toHaveLength(2);
    for (const audit of audits) {
      expect(audit.actorUserId).toBeNull();
      expect(audit.metadata).toMatchObject({
        job: 'renew-due-subscriptions',
        trigger: 'schedule',
      });
    }

    // Nothing left to do: a second run neither bills nor audits anything.
    await scheduler.runForAllTenants();
    expect(await prisma.auditLog.count({ where: auditFilter })).toBe(2);
    expect(await workspaces[0].invoices(subscriptions[0].id)).toHaveLength(2);
  });

  it('keeps running the other jobs of a tenant when one job fails', async () => {
    const workspace = await TestWorkspace.create(app.getHttpServer() as Server);
    const { id, tenantId } = await workspace.subscribe(await workspace.plan(), {
      startDate: new Date(Date.now() - 40 * DAY_MS).toISOString(),
    });
    const markOverdue = jest
      .spyOn(InvoicesService.prototype, 'runMarkOverdueInvoicesJob')
      .mockRejectedValue(new Error('database unavailable'));

    try {
      await app.get(BillingSchedulerService).runForAllTenants();
    } finally {
      markOverdue.mockRestore();
    }

    expect(await workspace.invoices(id)).toHaveLength(2);
    expect(
      await app.get(PrismaService).auditLog.count({
        where: { tenantId, action: 'admin_job.run' },
      }),
    ).toBe(1);
  });
});
