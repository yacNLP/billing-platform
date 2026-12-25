import { Module } from '@nestjs/common';
import { SubscriptionBillingService } from './subscription-billing.service';
import { SubscriptionRecoveryService } from './subscription-recovery.service';
import { SubscriptionReplacementService } from './subscription-replacement.service';
import { SubscriptionStatusService } from './subscription-status.service';
import { SubscriptionSuspensionService } from './subscription-suspension.service';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionsController } from './subscriptions.controller';
import { TenantModule } from 'src/common/tenant/tenant.module';

@Module({
  imports: [TenantModule],
  controllers: [SubscriptionsController],
  providers: [
    SubscriptionsService,
    SubscriptionBillingService,
    SubscriptionRecoveryService,
    SubscriptionReplacementService,
    SubscriptionStatusService,
    SubscriptionSuspensionService,
  ],
  exports: [
    SubscriptionsService,
    SubscriptionBillingService,
    SubscriptionRecoveryService,
  ],
})
export class SubscriptionsModule {}
