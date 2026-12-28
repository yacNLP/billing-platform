import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EmailModule } from 'src/email/email.module';
import { PaymentsModule } from '../payments/payments.module';
import { AutomaticEmailsService } from './automatic-emails.service';
import { CreditNotesService } from './credit-notes.service';
import { InvoiceRegularizationService } from './invoice-regularization.service';
import { InvoiceDraftsController } from './invoice-drafts.controller';
import { InvoiceDraftsService } from './invoice-drafts.service';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { TenantModule } from 'src/common/tenant/tenant.module';
import { TenantSettingsModule } from 'src/tenant-settings/tenant-settings.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { EmailWordingsController } from './email-wordings.controller';
import { EmailWordingsService } from './email-wordings.service';
import { InvoiceEmailCheckService } from './invoice-email-check.service';
import { InvoiceEmailService } from './invoice-email.service';
import { InvoiceLinksService } from './invoice-links.service';
import { StripeClientModule } from '../stripe/stripe-client.module';
import { InvoicePdfService } from './invoice-pdf.service';

@Module({
  imports: [
    AuthModule,
    TenantModule,
    TenantSettingsModule,
    EmailModule,
    SubscriptionsModule,
    PaymentsModule,
    StripeClientModule,
  ],
  controllers: [
    InvoicesController,
    InvoiceDraftsController,
    EmailWordingsController,
  ],
  providers: [
    InvoicesService,
    InvoiceDraftsService,
    AutomaticEmailsService,
    CreditNotesService,
    EmailWordingsService,
    InvoicePdfService,
    InvoiceEmailCheckService,
    InvoiceEmailService,
    InvoiceLinksService,
    InvoiceRegularizationService,
  ],
  exports: [
    InvoicesService,
    AutomaticEmailsService,
    CreditNotesService,
    InvoiceEmailService,
    InvoiceLinksService,
    InvoicePdfService,
  ],
})
export class InvoicesModule {}
