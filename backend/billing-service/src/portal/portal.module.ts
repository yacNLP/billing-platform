import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TenantModule } from '../common/tenant/tenant.module';
import { EmailModule } from '../email/email.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { OnlinePaymentsModule } from '../online-payments/online-payments.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { CustomerPortalController } from './customer-portal.controller';
import { CustomerPortalService } from './customer-portal.service';
import { PortalAccessController } from './portal-access.controller';
import { PortalBillingService } from './portal-billing.service';
import { PortalLinksService } from './portal-links.service';
import { PortalProfileService } from './portal-profile.service';
import { PortalSessionsService } from './portal-sessions.service';
import { PortalSubscriptionsService } from './portal-subscriptions.service';
import { PortalController } from './portal.controller';

/** The space where the customers of a company see their invoices and pay. */
@Module({
  imports: [
    AuthModule,
    TenantModule,
    EmailModule,
    InvoicesModule,
    OnlinePaymentsModule,
    SubscriptionsModule,
  ],
  controllers: [
    PortalAccessController,
    PortalController,
    CustomerPortalController,
  ],
  providers: [
    CustomerPortalService,
    PortalBillingService,
    PortalLinksService,
    PortalProfileService,
    PortalSessionsService,
    PortalSubscriptionsService,
  ],
})
export class PortalModule {}
