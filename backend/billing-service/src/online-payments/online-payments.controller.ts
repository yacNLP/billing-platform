import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedWhenReadOnly } from '../auth/access.decorators';
import { Requires } from '../auth/requires.decorator';
import { InvoiceLinksService } from '../invoices/invoice-links.service';
import { StripeAccountResponseDto } from '../stripe/dto/stripe-account-response.dto';
import { StripeAccountService } from '../stripe/stripe-account.service';

import { CreateOnlineRefundDto } from './dto/create-online-refund.dto';
import { OnlinePaymentsService } from './online-payments.service';
import { OnlineRefundsService } from './online-refunds.service';

@ApiTags('online-payments')
@ApiBearerAuth()
@Controller()
export class OnlinePaymentsController {
  constructor(
    private readonly account: StripeAccountService,
    private readonly links: InvoiceLinksService,
    private readonly payments: OnlinePaymentsService,
    private readonly refunds: OnlineRefundsService,
  ) {}

  @Get('payment-account')
  findAccount(): Promise<StripeAccountResponseDto> {
    return this.account.find();
  }

  @Requires('settings.manage')
  @HttpCode(200)
  @Post('payment-account/onboarding')
  startOnboarding(): Promise<{ url: string }> {
    return this.account.startOnboarding();
  }

  @Requires('settings.manage')
  @HttpCode(200)
  @AllowedWhenReadOnly()
  @Post('payment-account/refresh')
  refreshAccount(): Promise<StripeAccountResponseDto> {
    return this.account.refresh();
  }

  @Requires('settings.manage')
  @AllowedWhenReadOnly()
  @Delete('payment-account')
  disconnect(): Promise<StripeAccountResponseDto> {
    return this.account.disconnect();
  }

  @Requires('customers.contact')
  @HttpCode(200)
  @Post('invoices/:id/payment-link')
  getLink(@Param('id', ParseIntPipe) id: number): Promise<{ url: string }> {
    return this.links.getUrl(id);
  }

  @Requires('customers.contact')
  @HttpCode(200)
  @Post('invoices/:id/payment-link/renew')
  renewLink(@Param('id', ParseIntPipe) id: number): Promise<{ url: string }> {
    return this.links.renew(id);
  }

  @Requires('payments.manage')
  @AllowedWhenReadOnly()
  @Post('invoices/:id/online-refunds')
  refund(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateOnlineRefundDto,
  ) {
    return this.refunds.create(id, dto);
  }

  @Get('customers/:id/auto-pay')
  findAutoPay(@Param('id', ParseIntPipe) id: number) {
    return this.payments.findAutoPay(id);
  }

  @Requires('payments.manage')
  @HttpCode(204)
  @AllowedWhenReadOnly()
  @Delete('customers/:id/auto-pay')
  async stopAutoPay(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.payments.findAutoPay(id);
    await this.payments.stopAutoPay(id);
  }
}
