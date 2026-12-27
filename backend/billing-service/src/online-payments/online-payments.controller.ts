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
import { Role } from '../auth/role.enum';
import { Roles } from '../auth/roles.decorator';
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

  @Roles(Role.ADMIN)
  @HttpCode(200)
  @Post('payment-account/onboarding')
  startOnboarding(): Promise<{ url: string }> {
    return this.account.startOnboarding();
  }

  @Roles(Role.ADMIN)
  @HttpCode(200)
  @AllowedWhenReadOnly()
  @Post('payment-account/refresh')
  refreshAccount(): Promise<StripeAccountResponseDto> {
    return this.account.refresh();
  }

  @Roles(Role.ADMIN)
  @AllowedWhenReadOnly()
  @Delete('payment-account')
  disconnect(): Promise<StripeAccountResponseDto> {
    return this.account.disconnect();
  }

  @Roles(Role.ADMIN)
  @HttpCode(200)
  @Post('invoices/:id/payment-link')
  getLink(@Param('id', ParseIntPipe) id: number): Promise<{ url: string }> {
    return this.links.getUrl(id);
  }

  @Roles(Role.ADMIN)
  @HttpCode(200)
  @Post('invoices/:id/payment-link/renew')
  renewLink(@Param('id', ParseIntPipe) id: number): Promise<{ url: string }> {
    return this.links.renew(id);
  }

  @Roles(Role.ADMIN)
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

  @Roles(Role.ADMIN)
  @HttpCode(204)
  @AllowedWhenReadOnly()
  @Delete('customers/:id/auto-pay')
  async stopAutoPay(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.payments.findAutoPay(id);
    await this.payments.stopAutoPay(id);
  }
}
