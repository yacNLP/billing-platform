import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../auth/role.enum';
import { Roles } from '../auth/roles.decorator';
import { SubscriptionBillingService } from '../subscriptions/subscription-billing.service';
import { JobRunsQueryDto } from './dto/job-runs-query.dto';
import { RenewDueSubscriptionsDto } from './dto/renew-due-subscriptions.dto';
import { JobRunsService } from './job-runs.service';

@ApiTags('admin-jobs')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/jobs')
export class AdminJobsController {
  constructor(
    private readonly jobRuns: JobRunsService,
    private readonly subscriptionBilling: SubscriptionBillingService,
  ) {}

  @Post('collect-payments')
  collectPayments() {
    return this.jobRuns.run('collect-payments');
  }

  @Post('mark-overdue-invoices')
  markOverdueInvoices() {
    return this.jobRuns.run('mark-overdue-invoices');
  }

  @Post('update-past-due-subscriptions')
  updatePastDueSubscriptions() {
    return this.jobRuns.run('update-past-due-subscriptions');
  }

  @Post('expire-ended-subscriptions')
  expireEndedSubscriptions() {
    return this.jobRuns.run('expire-ended-subscriptions');
  }

  /** Dry run: nothing is written. */
  @Get('renew-due-subscriptions/preview')
  previewRenewals() {
    return this.subscriptionBilling.previewRenewals();
  }

  @Post('renew-due-subscriptions')
  renewDueSubscriptions(@Body() dto?: RenewDueSubscriptionsDto) {
    return this.jobRuns.run('renew-due-subscriptions', {
      catchUpConfirmation: dto?.catchUpConfirmation,
    });
  }

  /** Dry run: nothing is written. */
  @Get('generate-due-invoices/preview')
  previewDueInvoices() {
    return this.subscriptionBilling.previewDueInvoices();
  }

  @Post('generate-due-invoices')
  generateDueInvoices() {
    return this.jobRuns.run('generate-due-invoices');
  }

  @Post('send-invoices')
  sendInvoices() {
    return this.jobRuns.run('send-invoices');
  }

  @Post('exchange-e-invoices')
  exchangeEInvoices() {
    return this.jobRuns.run('exchange-e-invoices');
  }

  @Post('send-reminders')
  sendReminders() {
    return this.jobRuns.run('send-reminders');
  }

  @Get('runs')
  findRuns(@Query() query: JobRunsQueryDto) {
    return this.jobRuns.findAll(query);
  }

  /** For a job that takes longer than its request. */
  @Get('runs/:id')
  findRun(@Param('id', ParseIntPipe) id: number) {
    return this.jobRuns.findOne(id);
  }
}
