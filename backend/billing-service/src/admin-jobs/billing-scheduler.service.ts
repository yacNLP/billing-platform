import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ContextIdFactory, ModuleRef } from '@nestjs/core';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { MrrSnapshotsService } from '../analytics/mrr-snapshots.service';
import { errorMessage } from '../common/error.util';
import { SYSTEM_ACTOR } from '../common/tenant/tenant.context';
import { getBillingJobsCron } from '../config/env';
import { reportError } from '../monitoring/error-reporting';
import { PrismaService } from '../prisma.service';
import {
  BILLING_JOBS,
  BillingJob,
  BillingJobsService,
} from './billing-jobs.service';

/**
 * Runs the billing jobs of every tenant on a schedule.
 *
 * Every job is idempotent and writes conditionally, so an overlap with a manual
 * run or with another API instance cannot bill a period twice.
 */
@Injectable()
export class BillingSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(BillingSchedulerService.name);
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly moduleRef: ModuleRef,
    private readonly schedulerRegistry: SchedulerRegistry,
  ) {}

  onModuleInit(): void {
    const cronExpression = getBillingJobsCron();

    if (!cronExpression) {
      this.logger.log('scheduled billing jobs are disabled');
      return;
    }

    const cronJob = CronJob.from({
      cronTime: cronExpression,
      timeZone: 'UTC',
      onTick: () => this.runForAllTenants(),
    });

    this.schedulerRegistry.addCronJob('billing-jobs', cronJob);
    cronJob.start();
    this.logger.log(`scheduled billing jobs cron="${cronExpression}" UTC`);
  }

  async runForAllTenants(): Promise<void> {
    if (this.isRunning) {
      this.logger.warn('previous scheduled billing run is still in progress');
      return;
    }

    this.isRunning = true;

    try {
      const tenants = await this.prisma.tenant.findMany({
        select: { id: true },
        orderBy: { id: 'asc' },
      });

      for (const tenant of tenants) {
        await this.runForTenant(tenant.id);
      }

      this.logger.log(`scheduled billing run done tenants=${tenants.length}`);
    } catch (e: unknown) {
      reportError(e, { operation: 'scheduled billing run' });
      this.logger.error(`scheduled billing run failed: ${errorMessage(e)}`);
    } finally {
      this.isRunning = false;
    }
  }

  private async runForTenant(tenantId: number): Promise<void> {
    // The billing services are request-scoped and read their tenant from the
    // request, so each tenant gets its own context and its own instances.
    const contextId = ContextIdFactory.create();
    this.moduleRef.registerRequestByContextId(
      { tenantId, actor: SYSTEM_ACTOR },
      contextId,
    );

    try {
      const billingJobs = await this.moduleRef.resolve(
        BillingJobsService,
        contextId,
      );

      for (const job of BILLING_JOBS) {
        await this.runJob(billingJobs, job, tenantId);
      }

      const snapshots = await this.moduleRef.resolve(
        MrrSnapshotsService,
        contextId,
        { strict: false },
      );
      await snapshots.recordToday();
    } catch (e: unknown) {
      reportError(e, { operation: 'scheduled billing jobs', tenantId });
      // One failing tenant must not stop billing for the others.
      this.logger.error(
        `scheduled billing jobs failed tenantId=${tenantId}: ${errorMessage(e)}`,
      );
    }
  }

  private async runJob(
    billingJobs: BillingJobsService,
    job: BillingJob,
    tenantId: number,
  ): Promise<void> {
    try {
      await billingJobs.runFromSchedule(job);
    } catch (e: unknown) {
      reportError(e, { operation: job, tenantId });
      // The other jobs do not need this one to succeed.
      this.logger.error(
        `scheduled job ${job} failed tenantId=${tenantId}: ${errorMessage(e)}`,
      );
    }
  }
}
