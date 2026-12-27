import type { INestApplication } from '@nestjs/common';
import { BillingSchedulerService } from '../../src/admin-jobs/billing-scheduler.service';
import { JobRunnerService } from '../../src/admin-jobs/job-runner.service';
import { PrismaService } from '../../src/prisma.service';

/** What happens at the time of the schedule, until every job is finished. */
export async function runScheduledJobs(app: INestApplication): Promise<void> {
  await app
    .get(BillingSchedulerService)
    .queueForAllTenants(app.get(PrismaService));
  await finishQueuedJobs(app);
}

export async function finishQueuedJobs(app: INestApplication): Promise<void> {
  const runner = app.get(JobRunnerService);
  runner.wake();
  await runner.idle();
}
