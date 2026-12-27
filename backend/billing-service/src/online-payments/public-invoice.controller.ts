import { Body, Controller, HttpCode, Post, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuthThrottle } from '../auth/auth-throttle.decorator';
import { Public } from '../auth/public.decorator';
import {
  InvoiceTokenDto,
  PublicInvoiceDto,
  StartCheckoutDto,
} from './dto/public-invoice.dto';
import { PublicInvoiceService } from './public-invoice.service';

@ApiTags('public-invoice')
@Public()
@AuthThrottle('INVOICE_PAGE')
@Controller('public/invoice')
export class PublicInvoiceController {
  constructor(private readonly publicInvoice: PublicInvoiceService) {}

  @HttpCode(200)
  @Post()
  view(@Body() { token }: InvoiceTokenDto): Promise<PublicInvoiceDto> {
    return this.publicInvoice.view(token);
  }

  @HttpCode(200)
  @Post('pdf')
  async pdf(@Body() { token }: InvoiceTokenDto, @Res() response: Response) {
    const { buffer, filename } = await this.publicInvoice.getPdf(token);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    response.send(buffer);
  }

  @HttpCode(200)
  @Post('checkout')
  startCheckout(
    @Body() { savesMethod, token }: StartCheckoutDto,
  ): Promise<{ url: string }> {
    return this.publicInvoice.startCheckout(token, savesMethod);
  }

  @HttpCode(204)
  @Post('stop-auto-pay')
  stopAutoPay(@Body() { token }: InvoiceTokenDto): Promise<void> {
    return this.publicInvoice.stopAutoPay(token);
  }
}
