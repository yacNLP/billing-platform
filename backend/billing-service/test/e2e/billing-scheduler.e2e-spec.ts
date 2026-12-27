import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { BillingSchedulerService } from '../../src/admin-jobs/billing-scheduler.service';
import { JobRunnerService } from '../../src/admin-jobs/job-runner.service';
import { InvoicesService } from '../../src/invoices/invoices.service';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';
import { finishQueuedJobs, runScheduledJobs } from '../utils/e2e-jobs';
import { Mailbox } from '../utils/e2e-mailbox';
import { verifyWithoutEmail } from '../utils/e2e-signup';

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

    await runScheduledJobs(app);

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
    await runScheduledJobs(app);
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
      await runScheduledJobs(app);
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

  describe('schedule', () => {
    const CRON = '0 2 * * *';
    const at = (day: number, time: string) =>
      new Date(`2030-01-0${day}T${time}:00Z`);
    let prisma: PrismaService;
    let tenantId: number;
    const countRuns = () =>
      prisma.jobRun.count({ where: { tenantId, job: 'record-mrr' } });

    beforeAll(async () => {
      prisma = app.get(PrismaService);
      tenantId = await tenantOf(
        prisma,
        await TestWorkspace.create(app.getHttpServer() as Server),
      );
    });

    beforeEach(async () => {
      await prisma.jobSchedule.deleteMany();
      await prisma.jobRun.deleteMany({ where: { tenantId } });
    });

    it('does not run at once when it is turned on, then once a day', async () => {
      const scheduler = app.get(BillingSchedulerService);

      for (const [now, expected] of [
        [at(1, '10:00'), 0],
        [at(2, '01:59'), 0],
        [at(2, '02:00'), 1],
        [at(2, '02:01'), 1],
        // Stopped for two days: one run makes up for both.
        [at(5, '09:00'), 2],
        [at(5, '09:01'), 2],
      ] as const) {
        await scheduler.check(CRON, now);
        // The runs are queued in the future of the real clock.
        expect(await countRuns()).toBe(expected);
        await prisma.jobRun.updateMany({
          where: { status: 'QUEUED' },
          data: { status: 'SUCCEEDED', createdAt: now },
        });
      }
    });

    it('queues once when several instances check at the same time', async () => {
      const scheduler = app.get(BillingSchedulerService);
      await scheduler.check(CRON, at(1, '10:00'));

      await Promise.all(
        [0, 1, 2, 3].map((ms) =>
          scheduler.check(CRON, new Date(at(2, '02:00').getTime() + ms)),
        ),
      );

      expect(await countRuns()).toBe(1);
      await prisma.jobRun.deleteMany({ where: { status: 'QUEUED' } });
    });
  });

  describe('runs', () => {
    let prisma: PrismaService;
    let workspace: TestWorkspace;
    let tenantId: number;

    beforeEach(async () => {
      prisma = app.get(PrismaService);
      workspace = await TestWorkspace.create(app.getHttpServer() as Server);
      tenantId = await tenantOf(prisma, workspace);
    });

    it('takes over a run whose process stopped, without billing twice', async () => {
      const subscription = await workspace.subscribe(await workspace.plan(), {
        startDate: new Date(Date.now() - 40 * DAY_MS).toISOString(),
      });
      const { id } = await prisma.jobRun.create({
        data: {
          tenantId,
          job: 'renew-due-subscriptions',
          trigger: 'SCHEDULE',
          status: 'RUNNING',
          attempts: 1,
          leaseUntil: new Date(Date.now() - 1000),
        },
      });

      await finishQueuedJobs(app);

      expect(
        await prisma.jobRun.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({ status: 'SUCCEEDED', attempts: 2, updated: 1 });
      expect(await workspace.invoices(subscription.id)).toHaveLength(2);
    });

    it('leaves alone a run that another process still has', async () => {
      const { id } = await prisma.jobRun.create({
        data: {
          tenantId,
          job: 'record-mrr',
          trigger: 'SCHEDULE',
          status: 'RUNNING',
          attempts: 1,
          leaseUntil: new Date(Date.now() + 60_000),
        },
      });
      const waiting = await prisma.jobRun.create({
        data: { tenantId, job: 'mark-overdue-invoices', trigger: 'SCHEDULE' },
      });

      await finishQueuedJobs(app);

      const statuses = await prisma.jobRun.findMany({
        where: { id: { in: [id, waiting.id] } },
        orderBy: { id: 'asc' },
        select: { status: true, attempts: true },
      });
      expect(statuses).toEqual([
        { status: 'RUNNING', attempts: 1 },
        // The jobs of one company never overlap.
        { status: 'QUEUED', attempts: 0 },
      ]);
    });

    it('never runs two jobs of a company at the same time', async () => {
      let current = 0;
      let highest = 0;
      const job = jest
        .spyOn(InvoicesService.prototype, 'runMarkOverdueInvoicesJob')
        .mockImplementation(async () => {
          highest = Math.max(highest, ++current);
          await new Promise((resolve) => setTimeout(resolve, 30));
          current -= 1;
          return { scanned: 0, updated: 0, skipped: 0, failed: 0 };
        });

      try {
        const answers = await Promise.all(
          Array.from({ length: 6 }, () =>
            workspace.admin.post('/admin/jobs/mark-overdue-invoices'),
          ),
        );
        expect(answers.map(({ status }) => status)).toEqual(Array(6).fill(201));
        expect(answers.map(({ body }) => (body as Run).status)).toEqual(
          Array(6).fill('SUCCEEDED'),
        );
      } finally {
        job.mockRestore();
      }

      expect(highest).toBe(1);
    });

    it('tries a failed job again later, then tells the admins once', async () => {
      const mailbox = new Mailbox(app);
      await verifyWithoutEmail(prisma, workspace.email);
      const mode = process.env.EMAIL_MODE;
      process.env.EMAIL_MODE = 'file';
      const job = jest
        .spyOn(InvoicesService.prototype, 'runMarkOverdueInvoicesJob')
        .mockRejectedValue(new Error('secret detail of someone@example.com'));
      const { id } = await prisma.jobRun.create({
        data: { tenantId, job: 'mark-overdue-invoices', trigger: 'SCHEDULE' },
      });

      try {
        for (const attempt of [1, 2]) {
          await finishQueuedJobs(app);
          const run = await prisma.jobRun.findUniqueOrThrow({ where: { id } });
          expect(run).toMatchObject({ status: 'QUEUED', attempts: attempt });
          expect(run.runAt.getTime()).toBeGreaterThan(Date.now() + 60_000);
          await prisma.jobRun.update({
            where: { id },
            data: { runAt: new Date() },
          });
        }

        await finishQueuedJobs(app);
        await prisma.jobRun.create({
          data: {
            tenantId,
            job: 'mark-overdue-invoices',
            trigger: 'SCHEDULE',
            attempts: 2,
          },
        });
        await finishQueuedJobs(app);
      } finally {
        job.mockRestore();
        process.env.EMAIL_MODE = mode ?? 'noop';
      }

      // The reason is for the logs: it can quote personal data.
      const runs = await workspace.admin.get('/admin/jobs/runs').expect(200);
      expect((runs.body as { data: Run[] }).data).toEqual([
        expect.objectContaining({
          status: 'FAILED',
          error: 'Unexpected error',
        }),
        expect.objectContaining({
          status: 'FAILED',
          error: 'Unexpected error',
        }),
      ]);
      expect(
        await prisma.emailMessage.count({
          where: { tenantId, kind: 'job_failure' },
        }),
      ).toBe(1);
      expect(mailbox.to(workspace.email).length).toBeLessThanOrEqual(1);

      const actionsOf = async () =>
        (
          await workspace.admin
            .get('/revenue-actions?type=FAILED_JOB')
            .expect(200)
        ).body as { total: number };
      expect((await actionsOf()).total).toBe(1);

      await workspace.runJob('mark-overdue-invoices');
      expect((await actionsOf()).total).toBe(0);
    });

    it('answers before the end of a long job, which goes on', async () => {
      const runner = app.get(JobRunnerService);
      const userId = (
        await prisma.user.findUniqueOrThrow({
          where: { email: workspace.email },
        })
      ).id;
      let finish = () => {};
      const job = jest
        .spyOn(InvoicesService.prototype, 'runMarkOverdueInvoicesJob')
        .mockImplementation(async () => {
          await new Promise<void>((resolve) => (finish = resolve));
          return { scanned: 1, updated: 1, skipped: 0, failed: 0 };
        });

      try {
        const run = await runner.runForAdmin(
          tenantId,
          userId,
          'mark-overdue-invoices',
          {},
          300,
        );
        expect(run.status).toBe('RUNNING');

        finish();
        await runner.idle();

        const res = await workspace.admin
          .get(`/admin/jobs/runs/${run.id}`)
          .expect(200);
        expect(res.body).toMatchObject({ status: 'SUCCEEDED', updated: 1 });
        expect(res.body).not.toHaveProperty('tenantId');
      } finally {
        finish();
        job.mockRestore();
      }
    });

    it('keeps the journal of a company from the others and from its members', async () => {
      const run = (
        await workspace.admin.post('/admin/jobs/mark-overdue-invoices')
      ).body as Run;
      const stranger = await TestWorkspace.create(
        app.getHttpServer() as Server,
      );
      const member = await workspace.loginAs(
        (await workspace.addMember('USER')).email,
      );

      await stranger.admin.get(`/admin/jobs/runs/${run.id}`).expect(404);
      const list = await stranger.admin.get('/admin/jobs/runs').expect(200);
      expect(list.body).toMatchObject({ total: 0 });
      await member.get('/admin/jobs/runs').expect(403);
      await member.get(`/admin/jobs/runs/${run.id}`).expect(403);
    });
  });
});

type Run = { id: number; status: string; error: string | null };

async function tenantOf(
  prisma: PrismaService,
  { email }: TestWorkspace,
): Promise<number> {
  return (await prisma.user.findUniqueOrThrow({ where: { email } })).tenantId;
}
