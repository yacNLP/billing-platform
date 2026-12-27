import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { TenantModule } from '../common/tenant/tenant.module';
import { EInvoicingModule } from '../e-invoicing/e-invoicing.module';
import { EmailModule } from '../email/email.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { OnlinePaymentsModule } from '../online-payments/online-payments.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { WorkspacePlanModule } from '../workspace-plan/workspace-plan.module';
import { AdminJobsController } from './admin-jobs.controller';
import { BillingJobsService } from './billing-jobs.service';
import { BillingSchedulerService } from './billing-scheduler.service';
import { JobFailureNotifier } from './job-failure-notifier.service';
import { JobRunnerService } from './job-runner.service';
import { JobRunsService } from './job-runs.service';

@Module({
  imports: [
    TenantModule,
    AnalyticsModule,
    EInvoicingModule,
    EmailModule,
    InvoicesModule,
    OnlinePaymentsModule,
    SubscriptionsModule,
    WorkspacePlanModule,
  ],
  controllers: [AdminJobsController],
  providers: [
    BillingJobsService,
    BillingSchedulerService,
    JobFailureNotifier,
    JobRunnerService,
    JobRunsService,
  ],
})
export class AdminJobsModule {}
