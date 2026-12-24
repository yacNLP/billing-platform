import { Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../auth/role.enum';
import { Roles } from '../auth/roles.decorator';
import { BillingJobsService } from './billing-jobs.service';

@ApiTags('admin-jobs')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin/jobs')
export class AdminJobsController {
  constructor(private readonly billingJobs: BillingJobsService) {}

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

  @Post('renew-due-subscriptions')
  renewDueSubscriptions() {
    return this.billingJobs.runFromAdmin('renew-due-subscriptions');
  }

  @Post('generate-due-invoices')
  generateDueInvoices() {
    return this.billingJobs.runFromAdmin('generate-due-invoices');
  }
}
