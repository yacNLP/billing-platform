import { Module } from '@nestjs/common';
import { TenantModule } from '../common/tenant/tenant.module';
import { EInvoiceDocumentsService } from './e-invoice-documents.service';
import { EInvoiceExchangeService } from './e-invoice-exchange.service';
import { EInvoicingAccountService } from './e-invoicing-account.service';
import { EInvoicingController } from './e-invoicing.controller';
import { PlatformClient } from './platform-client.service';

@Module({
  imports: [TenantModule],
  controllers: [EInvoicingController],
  providers: [
    EInvoiceDocumentsService,
    EInvoiceExchangeService,
    EInvoicingAccountService,
    PlatformClient,
  ],
  exports: [EInvoiceExchangeService, EInvoiceDocumentsService],
})
export class EInvoicingModule {}
