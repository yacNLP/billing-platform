import { Injectable } from '@nestjs/common';
import { MrrSnapshotsService } from '../analytics/mrr-snapshots.service';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { EInvoiceExchangeService } from '../e-invoicing/e-invoice-exchange.service';
import { AutomaticEmailsService } from '../invoices/automatic-emails.service';
import { InvoicesService } from '../invoices/invoices.service';
import { AutomaticCollectionService } from '../online-payments/automatic-collection.service';
import { SubscriptionBillingService } from '../subscriptions/subscription-billing.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import type { JobSummary } from './job-summary.type';
import type { BillingJob, JobOptions } from './jobs';

/** The billing jobs of the current tenant. */
@Injectable()
export class BillingJobsService {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly subscriptionsService: SubscriptionsService,
    private readonly subscriptionBilling: SubscriptionBillingService,
    private readonly automaticEmails: AutomaticEmailsService,
    private readonly automaticCollection: AutomaticCollectionService,
    private readonly eInvoiceExchange: EInvoiceExchangeService,
    private readonly mrrSnapshots: MrrSnapshotsService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /**
   * A scheduled run never catches up on several missed periods, which needs an
   * admin to review a dry run. It is not audited when it did nothing, to keep
   * the log readable: the journal of the jobs has every run.
   */
  async run(
    job: BillingJob,
    trigger: 'manual' | 'schedule',
    options: JobOptions,
  ): Promise<JobSummary> {
    const summary = await this.execute(job, options);

    if (
      trigger === 'manual' ||
      (job !== 'record-mrr' && (summary.updated > 0 || summary.failed > 0))
    ) {
      await this.auditLogs.record({
        action: AuditLogAction.AdminJobRun,
        entityType: AuditLogEntityType.AdminJob,
        metadata: { job, trigger, ...summary },
      });
    }

    return summary;
  }

  private async execute(
    job: BillingJob,
    { catchUpConfirmation }: JobOptions,
  ): Promise<JobSummary> {
    switch (job) {
      case 'collect-payments':
        return this.automaticCollection.run();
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
      case 'send-invoices':
        return this.automaticEmails.sendNewInvoices();
      case 'exchange-e-invoices':
        return this.eInvoiceExchange.run();
      case 'send-reminders':
        return this.automaticEmails.sendReminders();
      case 'record-mrr':
        await this.mrrSnapshots.recordToday();
        return { scanned: 1, updated: 1, skipped: 0, failed: 0 };
    }
  }
}
