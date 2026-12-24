import { Module } from '@nestjs/common';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionRecoveryService } from './subscription-recovery.service';
import { SubscriptionsController } from './subscriptions.controller';
import { TenantModule } from 'src/common/tenant/tenant.module';

@Module({
  imports: [TenantModule],
  controllers: [SubscriptionsController],
  providers: [SubscriptionsService, SubscriptionRecoveryService],
  exports: [SubscriptionsService, SubscriptionRecoveryService],
})
export class SubscriptionsModule {}
