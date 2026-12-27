import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { TenantModule } from '../common/tenant/tenant.module';
import { EmailModule } from '../email/email.module';
import { StripeClientModule } from '../stripe/stripe-client.module';
import { OffersService } from './offers.service';
import { PlatformBillingService } from './platform-billing.service';
import { PublicOffersController } from './public-offers.controller';
import { SupportAccessService } from './support-access.service';
import { TrialNoticesService } from './trial-notices.service';
import { WorkspacePlanController } from './workspace-plan.controller';
import { WorkspacePlanService } from './workspace-plan.service';

/** How RevenueOps sells itself to the companies. */
@Module({
  imports: [AuditLogsModule, EmailModule, StripeClientModule, TenantModule],
  controllers: [PublicOffersController, WorkspacePlanController],
  providers: [
    OffersService,
    PlatformBillingService,
    SupportAccessService,
    TrialNoticesService,
    WorkspacePlanService,
  ],
  exports: [OffersService, PlatformBillingService, TrialNoticesService],
})
export class WorkspacePlanModule {}
