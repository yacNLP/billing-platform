import { Module } from '@nestjs/common';
import { TenantModule } from '../common/tenant/tenant.module';
import { EmailModule } from '../email/email.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { PaymentsModule } from '../payments/payments.module';
import { StripeAccountService } from '../stripe/stripe-account.service';
import { StripeClientModule } from '../stripe/stripe-client.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { AutomaticCollectionService } from './automatic-collection.service';
import { DisputesService } from './disputes.service';
import { OnlinePaymentsController } from './online-payments.controller';
import { OnlinePaymentsService } from './online-payments.service';
import { OnlineRefundsService } from './online-refunds.service';
import { PaymentMethodSetupsService } from './payment-method-setups.service';
import { PaymentSyncService } from './payment-sync.service';
import { PublicInvoiceController } from './public-invoice.controller';
import { PublicInvoiceService } from './public-invoice.service';
import { StripeEventsService } from './stripe-events.service';
import { StripeWebhookController } from './stripe-webhook.controller';

@Module({
  imports: [
    TenantModule,
    EmailModule,
    InvoicesModule,
    PaymentsModule,
    StripeClientModule,
    SubscriptionsModule,
  ],
  controllers: [
    OnlinePaymentsController,
    PublicInvoiceController,
    StripeWebhookController,
  ],
  providers: [
    AutomaticCollectionService,
    DisputesService,
    OnlinePaymentsService,
    OnlineRefundsService,
    PaymentMethodSetupsService,
    PaymentSyncService,
    PublicInvoiceService,
    StripeAccountService,
    StripeEventsService,
  ],
  exports: [
    AutomaticCollectionService,
    OnlinePaymentsService,
    PaymentMethodSetupsService,
  ],
})
export class OnlinePaymentsModule {}
