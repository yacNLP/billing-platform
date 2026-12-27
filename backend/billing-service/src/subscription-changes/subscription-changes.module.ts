import { Module } from '@nestjs/common';
import { TenantModule } from '../common/tenant/tenant.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { StripeClientModule } from '../stripe/stripe-client.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { SubscriptionChangesController } from './subscription-changes.controller';
import { SubscriptionChangesService } from './subscription-changes.service';
import { SubscriptionDiscountsService } from './subscription-discounts.service';

@Module({
  imports: [
    TenantModule,
    InvoicesModule,
    SubscriptionsModule,
    StripeClientModule,
  ],
  controllers: [SubscriptionChangesController],
  providers: [SubscriptionChangesService, SubscriptionDiscountsService],
})
export class SubscriptionChangesModule {}
