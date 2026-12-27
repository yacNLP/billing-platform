import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AnalyticsModule } from '../analytics/analytics.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { AdminJobsController } from './admin-jobs.controller';
import { BillingJobsService } from './billing-jobs.service';
import { BillingSchedulerService } from './billing-scheduler.service';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    AnalyticsModule,
    InvoicesModule,
    SubscriptionsModule,
  ],
  controllers: [AdminJobsController],
  providers: [BillingJobsService, BillingSchedulerService],
})
export class AdminJobsModule {}
