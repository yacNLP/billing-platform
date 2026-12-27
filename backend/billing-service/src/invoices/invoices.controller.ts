import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedWhenReadOnly } from '../auth/access.decorators';
import { Role } from 'src/auth/role.enum';
import { Roles } from 'src/auth/roles.decorator';
import { CancelMoneyDto } from '../payments/dto/cancel-money.dto';
import { CreateRefundDto } from '../payments/dto/create-refund.dto';
import { RefundsService } from '../payments/refunds.service';
import { CreditNotesService } from './credit-notes.service';
import {
  CreateCreditNoteDto,
  PreviewCreditNoteDto,
} from './dto/create-credit-note.dto';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { InvoiceEmailService } from './invoice-email.service';
import { ResolveRegularizationDto } from './dto/resolve-regularization.dto';
import { InvoiceRegularizationService } from './invoice-regularization.service';
import { InvoicesQueryDto } from './dto/invoices-query.dto';
import { GeneratedInvoicePdf, InvoicePdfService } from './invoice-pdf.service';
import { InvoicesService } from './invoices.service';

@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly invoicePdfService: InvoicePdfService,
    private readonly invoiceEmailService: InvoiceEmailService,
    private readonly regularizationService: InvoiceRegularizationService,
    private readonly creditNotesService: CreditNotesService,
    private readonly refundsService: RefundsService,
  ) {}

  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreateInvoiceDto) {
    return this.invoicesService.create(dto);
  }

  @Get()
  findAll(@Query() query: InvoicesQueryDto) {
    return this.invoicesService.findAll(query);
  }

  @Roles(Role.ADMIN, Role.USER)
  @Get(':id/pdf')
  async downloadPdf(
    @Param('id', ParseIntPipe) id: number,
    @Res() response: Response,
  ) {
    sendPdf(response, await this.invoicePdfService.generateInvoicePdf(id));
  }

  @Get(':id/credit-notes/:creditNoteId/pdf')
  async downloadCreditNotePdf(
    @Param('id', ParseIntPipe) id: number,
    @Param('creditNoteId', ParseIntPipe) creditNoteId: number,
    @Res() response: Response,
  ) {
    sendPdf(
      response,
      await this.invoicePdfService.generateCreditNotePdf(id, creditNoteId),
    );
  }

  @Roles(Role.ADMIN)
  @Post(':id/send-email')
  sendEmail(@Param('id', ParseIntPipe) id: number) {
    return this.invoiceEmailService.sendInvoiceEmail(id);
  }

  @Roles(Role.ADMIN)
  @Get(':id/emails')
  findEmails(@Param('id', ParseIntPipe) id: number) {
    return this.invoiceEmailService.findEmails(id);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.invoicesService.findOne(id);
  }

  @Get(':id/regularizations')
  findRegularizations(@Param('id', ParseIntPipe) id: number) {
    return this.regularizationService.findForInvoice(id);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/regularization')
  resolveRegularization(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ResolveRegularizationDto,
  ) {
    return this.invoicesService.resolveRegularization(id, dto);
  }

  /** Computes the VAT of a credit note without creating it. */
  @Roles(Role.ADMIN)
  @HttpCode(200)
  @Post(':id/credit-notes/preview')
  previewCreditNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PreviewCreditNoteDto,
  ) {
    return this.creditNotesService.preview(id, dto);
  }

  @Roles(Role.ADMIN)
  @Post(':id/credit-notes')
  createCreditNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateCreditNoteDto,
  ) {
    return this.creditNotesService.create(id, dto);
  }

  @Roles(Role.ADMIN)
  // The money due to a customer does not wait.
  @AllowedWhenReadOnly()
  @Post(':id/refunds')
  createRefund(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateRefundDto,
  ) {
    return this.refundsService.create(id, dto);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/refunds/:refundId/cancel')
  cancelRefund(
    @Param('id', ParseIntPipe) id: number,
    @Param('refundId', ParseIntPipe) refundId: number,
    @Body() dto: CancelMoneyDto,
  ) {
    return this.refundsService.cancel(id, refundId, dto);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/paid')
  markAsPaid(@Param('id', ParseIntPipe) id: number) {
    return this.invoicesService.markAsPaid(id);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/void')
  markAsVoid(@Param('id', ParseIntPipe) id: number) {
    return this.invoicesService.markAsVoid(id);
  }

  @Roles(Role.ADMIN)
  @Patch(':id/overdue')
  markAsOverdue(@Param('id', ParseIntPipe) id: number) {
    return this.invoicesService.markAsOverdue(id);
  }
}

function sendPdf(response: Response, pdf: GeneratedInvoicePdf): void {
  response.setHeader('Content-Type', 'application/pdf');
  response.setHeader(
    'Content-Disposition',
    `inline; filename="${pdf.filename}"`,
  );
  response.send(pdf.buffer);
}
