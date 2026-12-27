import { Module } from '@nestjs/common';
import { TenantModule } from '../common/tenant/tenant.module';
import { EInvoicingModule } from '../e-invoicing/e-invoicing.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { EInvoiceActionsService } from './e-invoice-actions.service';
import { RevenueActionsController } from './revenue-actions.controller';
import { RevenueActionsService } from './revenue-actions.service';

@Module({
  imports: [TenantModule, EInvoicingModule, SubscriptionsModule],
  controllers: [RevenueActionsController],
  providers: [EInvoiceActionsService, RevenueActionsService],
})
export class RevenueActionsModule {}
