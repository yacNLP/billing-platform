import { Module } from '@nestjs/common';
import { TenantModule } from 'src/common/tenant/tenant.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { StripeClientModule } from '../stripe/stripe-client.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { RefundsService } from './refunds.service';

@Module({
  imports: [TenantModule, StripeClientModule, SubscriptionsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, RefundsService],
  exports: [RefundsService],
})
export class PaymentsModule {}
