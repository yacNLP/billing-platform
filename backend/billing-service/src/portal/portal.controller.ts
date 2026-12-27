import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthThrottle } from '../auth/auth-throttle.decorator';
import { Public } from '../auth/public.decorator';
import { TrustedOriginGuard } from '../auth/trusted-origin.guard';
import type { Paginated } from '../common/dto/paginated.type';
import type { GeneratedInvoicePdf } from '../invoices/invoice-pdf.service';
import {
  PortalCheckoutDto,
  PortalInvoiceDetailsDto,
  PortalInvoiceDto,
  PortalMovementDto,
  PortalOverviewDto,
  PortalPageQueryDto,
  PortalSubscriptionDto,
  UpdatePortalProfileDto,
} from './dto/portal.dto';
import { PortalBillingService } from './portal-billing.service';
import { PortalProfileService } from './portal-profile.service';
import { PortalSubscriptionsService } from './portal-subscriptions.service';
import { PortalCustomer, PortalGuard } from './portal.guard';

/**
 * What a customer sees and does by themselves. Public for the accounts of the
 * dashboard only: PortalGuard asks for the session of a customer.
 */
@ApiTags('portal')
@ApiCookieAuth()
@Public()
@AuthThrottle('PORTAL')
@UseGuards(TrustedOriginGuard, PortalGuard)
@Controller('portal')
export class PortalController {
  constructor(
    private readonly profile: PortalProfileService,
    private readonly billing: PortalBillingService,
    private readonly subscriptions: PortalSubscriptionsService,
  ) {}

  @Get('me')
  getOverview(@PortalCustomer() customer: number): Promise<PortalOverviewDto> {
    return this.profile.getOverview(customer);
  }

  @Patch('me')
  update(
    @PortalCustomer() customer: number,
    @Body() dto: UpdatePortalProfileDto,
  ): Promise<PortalOverviewDto> {
    return this.profile.update(customer, dto);
  }

  /** On every device. */
  @HttpCode(204)
  @Delete('sessions')
  closeAll(@PortalCustomer() customer: number): Promise<void> {
    return this.profile.closeAllSessions(customer);
  }

  @HttpCode(200)
  @Post('payment-method')
  changePaymentMethod(
    @PortalCustomer() customer: number,
  ): Promise<{ url: string }> {
    return this.profile.changePaymentMethod(customer);
  }

  @HttpCode(204)
  @Delete('payment-method')
  stopAutoPay(@PortalCustomer() customer: number): Promise<void> {
    return this.profile.stopAutoPay(customer);
  }

  @Get('subscriptions')
  findSubscriptions(
    @PortalCustomer() customer: number,
  ): Promise<PortalSubscriptionDto[]> {
    return this.subscriptions.findAll(customer);
  }

  @HttpCode(204)
  @Post('subscriptions/:id/cancel')
  cancel(
    @PortalCustomer() customer: number,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    return this.subscriptions.cancel(customer, id);
  }

  @HttpCode(204)
  @Post('subscriptions/:id/undo-cancellation')
  undoCancellation(
    @PortalCustomer() customer: number,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    return this.subscriptions.undoCancellation(customer, id);
  }

  @Get('invoices')
  findInvoices(
    @PortalCustomer() customer: number,
    @Query() { page }: PortalPageQueryDto,
  ): Promise<Paginated<PortalInvoiceDto>> {
    return this.billing.findInvoices(customer, page);
  }

  @Get('invoices/:id')
  getInvoice(
    @PortalCustomer() customer: number,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<PortalInvoiceDetailsDto> {
    return this.billing.getInvoice(customer, id);
  }

  @Get('invoices/:id/pdf')
  async getInvoicePdf(
    @PortalCustomer() customer: number,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    sendPdf(res, await this.billing.getInvoicePdf(customer, id));
  }

  @Get('invoices/:id/credit-notes/:creditNoteId/pdf')
  async getCreditNotePdf(
    @PortalCustomer() customer: number,
    @Param('id', ParseIntPipe) id: number,
    @Param('creditNoteId', ParseIntPipe) creditNoteId: number,
    @Res() res: Response,
  ): Promise<void> {
    sendPdf(
      res,
      await this.billing.getCreditNotePdf(customer, id, creditNoteId),
    );
  }

  @HttpCode(200)
  @Post('invoices/:id/checkout')
  pay(
    @PortalCustomer() customer: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() { savesMethod }: PortalCheckoutDto,
  ): Promise<{ url: string }> {
    return this.billing.pay(customer, id, savesMethod);
  }

  @Get('payments')
  findMovements(
    @PortalCustomer() customer: number,
    @Query() { page }: PortalPageQueryDto,
  ): Promise<Paginated<PortalMovementDto>> {
    return this.billing.findMovements(customer, page);
  }
}

function sendPdf(res: Response, { buffer, filename }: GeneratedInvoicePdf) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
}
