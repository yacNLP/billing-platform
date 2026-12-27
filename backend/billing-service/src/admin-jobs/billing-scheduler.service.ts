import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CronTime } from 'cron';
import { errorMessage } from '../common/error.util';
import { getBillingJobsCron } from '../config/env';
import { reportError } from '../monitoring/error-reporting';
import { PrismaService } from '../prisma.service';
import { JobRunnerService } from './job-runner.service';
import { getWorkspaceAccess } from '../workspace-plan/workspace-access';
import { TrialNoticesService } from '../workspace-plan/trial-notices.service';
import { BILLING_JOBS, JOBS_OF_A_PLAN } from './jobs';

const NAME = 'billing-jobs';
const CHECK_INTERVAL_MS = 60_000;
const JOURNAL_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Queues the billing jobs of every company at the times of BILLING_JOBS_CRON.
 *
 * The last time is in the database. A run missed while the API was stopped is
 * therefore done when it starts again, once, and several instances share it.
 */
@Injectable()
export class BillingSchedulerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(BillingSchedulerService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: JobRunnerService,
    private readonly trialNotices: TrialNoticesService,
  ) {}

  onApplicationBootstrap(): void {
    const cron = getBillingJobsCron();

    if (!cron) {
      this.logger.log('scheduled billing jobs are disabled');
      return;
    }

    this.logger.log(`scheduled billing jobs cron="${cron}" UTC`);
    this.timer = setInterval(() => void this.check(cron), CHECK_INTERVAL_MS);
    void this.check(cron);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async check(cron: string, now = new Date()): Promise<void> {
    try {
      const queued = await this.queueIfDue(cron, now);

      if (queued !== null) {
        this.logger.log(`scheduled billing run queued=${queued}`);
        await this.trialNotices.send(now);
      }

      // Also starts the new attempts of the jobs that failed.
      this.runner.wake();
    } catch (error: unknown) {
      reportError(error, { operation: 'billing schedule' });
      this.logger.error(`billing schedule failed: ${errorMessage(error)}`);
    }
  }

  /**
   * The number of jobs queued, or null when it is not the time. Several missed
   * times make a single run: the jobs catch up by themselves.
   */
  private async queueIfDue(cron: string, now: Date): Promise<number | null> {
    return this.prisma.$transaction(async (tx) => {
      // Turning the schedule on does not run it at once.
      await tx.jobSchedule.createMany({
        data: { name: NAME, lastSlotAt: now },
        skipDuplicates: true,
      });
      // Another instance that does the same waits here, then finds it done.
      const [{ lastSlotAt }] = await tx.$queryRaw<{ lastSlotAt: Date }[]>`
        SELECT "lastSlotAt" FROM "JobSchedule" WHERE "name" = ${NAME} FOR UPDATE`;
      const next = new CronTime(cron, 'UTC').getNextDateFrom(lastSlotAt);

      if (next.toMillis() > now.getTime()) {
        return null;
      }

      await tx.jobSchedule.update({
        where: { name: NAME },
        data: { lastSlotAt: now },
      });
      await tx.jobRun.deleteMany({
        where: {
          status: { in: ['SUCCEEDED', 'FAILED'] },
          createdAt: { lt: new Date(now.getTime() - JOURNAL_DAYS * DAY_MS) },
        },
      });

      await tx.stripeEvent.deleteMany({
        where: {
          createdAt: { lt: new Date(now.getTime() - JOURNAL_DAYS * DAY_MS) },
        },
      });

      return this.queueForAllTenants(tx, now);
    });
  }

  /**
   * A job still waiting from the previous time is not queued twice. A company
   * whose plan has ended is not billed for: its own debts are still followed.
   */
  async queueForAllTenants(
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<number> {
    const plans = await tx.workspacePlan.findMany({
      where: { status: { not: 'ACTIVE' } },
    });
    const readOnly = plans
      .filter((plan) => getWorkspaceAccess(plan, now).isReadOnly)
      .map(({ tenantId }) => tenantId);

    return tx.$executeRaw`
      INSERT INTO "JobRun" ("tenantId", "job", "trigger", "runAt", "createdAt")
      SELECT t."id", j."job", 'SCHEDULE', ${now}, ${now}
      FROM "Tenant" t
      CROSS JOIN unnest(${[...BILLING_JOBS]}::text[]) WITH ORDINALITY AS j("job", "position")
      WHERE t."closedAt" IS NULL
        AND NOT (t."id" = ANY(${readOnly}::int[])
          AND j."job" = ANY(${[...JOBS_OF_A_PLAN]}::text[]))
        AND NOT EXISTS (
        SELECT 1 FROM "JobRun" r
        WHERE r."tenantId" = t."id" AND r."job" = j."job"
          AND r."trigger" = 'SCHEDULE' AND r."status" = 'QUEUED'
      )
      ORDER BY t."id", j."position"`;
  }
}
