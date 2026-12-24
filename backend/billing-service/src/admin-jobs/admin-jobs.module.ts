import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { InvoicesModule } from '../invoices/invoices.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { AdminJobsController } from './admin-jobs.controller';
import { BillingJobsService } from './billing-jobs.service';
import { BillingSchedulerService } from './billing-scheduler.service';

@Module({
  imports: [ScheduleModule.forRoot(), InvoicesModule, SubscriptionsModule],
  controllers: [AdminJobsController],
  providers: [BillingJobsService, BillingSchedulerService],
})
export class AdminJobsModule {}
