import { Injectable } from '@nestjs/common';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { InvoicesService } from '../invoices/invoices.service';
import { SubscriptionBillingService } from '../subscriptions/subscription-billing.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import type { JobSummary } from './job-summary.type';

/**
 * In execution order. Debts are evaluated first, so that statuses are up to
 * date. The current periods are billed before a subscription ends or moves to
 * the next one, and ended subscriptions expire before the renewals. A late payment does not
 * stop billing: only a suspension confirmed by an admin does.
 */
export const BILLING_JOBS = [
  'mark-overdue-invoices',
  'update-past-due-subscriptions',
  'generate-due-invoices',
  'expire-ended-subscriptions',
  'renew-due-subscriptions',
] as const;

export type BillingJob = (typeof BILLING_JOBS)[number];

type JobOptions = {
  /** Of the renewal preview, for the renewal job only. */
  catchUpConfirmation?: string;
};

/** Billing jobs of the current tenant, shared by the API and the scheduler. */
@Injectable()
export class BillingJobsService {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly subscriptionBilling: SubscriptionBillingService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async runFromAdmin(
    job: BillingJob,
    options: JobOptions = {},
  ): Promise<JobSummary> {
    const summary = await this.execute(job, options);
    await this.recordRun(job, 'manual', summary);
    return summary;
  }

  /**
   * Never catches up on several missed periods, which needs an admin to review a
   * dry run. Runs that did nothing are not audited, to keep the log readable.
   */
  async runFromSchedule(job: BillingJob): Promise<JobSummary> {
    const summary = await this.execute(job);

    if (summary.updated > 0 || summary.failed > 0) {
      await this.recordRun(job, 'schedule', summary);
    }

    return summary;
  }

  private execute(
    job: BillingJob,
    { catchUpConfirmation }: JobOptions = {},
  ): Promise<JobSummary> {
    switch (job) {
      case 'mark-overdue-invoices':
        return this.invoicesService.runMarkOverdueInvoicesJob();
      case 'update-past-due-subscriptions':
        return this.subscriptionsService.updatePastDueSubscriptions();
      case 'expire-ended-subscriptions':
        return this.subscriptionsService.runExpireEndedSubscriptionsJob();
      case 'renew-due-subscriptions':
        return this.subscriptionBilling.runRenewDueSubscriptionsJob(
          catchUpConfirmation,
        );
      case 'generate-due-invoices':
        return this.subscriptionBilling.runGenerateDueInvoicesJob();
    }
  }

  private async recordRun(
    job: BillingJob,
    trigger: 'manual' | 'schedule',
    summary: JobSummary,
  ): Promise<void> {
    await this.auditLogs.record({
      action: AuditLogAction.AdminJobRun,
      entityType: AuditLogEntityType.AdminJob,
      metadata: { job, trigger, ...summary },
    });
  }
}
