import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../auth/role.enum';
import { Roles } from '../auth/roles.decorator';
import { SubscriptionBillingService } from '../subscriptions/subscription-billing.service';
import { BillingJobsService } from './billing-jobs.service';
import { RenewDueSubscriptionsDto } from './dto/renew-due-subscriptions.dto';

@ApiTags('admin-jobs')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/jobs')
export class AdminJobsController {
  constructor(
    private readonly billingJobs: BillingJobsService,
    private readonly subscriptionBilling: SubscriptionBillingService,
  ) {}

  @Post('mark-overdue-invoices')
  markOverdueInvoices() {
    return this.billingJobs.runFromAdmin('mark-overdue-invoices');
  }

  @Post('update-past-due-subscriptions')
  updatePastDueSubscriptions() {
    return this.billingJobs.runFromAdmin('update-past-due-subscriptions');
  }

  @Post('expire-ended-subscriptions')
  expireEndedSubscriptions() {
    return this.billingJobs.runFromAdmin('expire-ended-subscriptions');
  }

  /** Dry run: nothing is written. */
  @Get('renew-due-subscriptions/preview')
  previewRenewals() {
    return this.subscriptionBilling.previewRenewals();
  }

  @Post('renew-due-subscriptions')
  renewDueSubscriptions(@Body() dto?: RenewDueSubscriptionsDto) {
    return this.billingJobs.runFromAdmin('renew-due-subscriptions', {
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
    return this.billingJobs.runFromAdmin('generate-due-invoices');
  }
}
