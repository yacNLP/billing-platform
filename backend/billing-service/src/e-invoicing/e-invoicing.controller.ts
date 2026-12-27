import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AllowedWhenReadOnly } from '../auth/access.decorators';
import { Requires } from '../auth/requires.decorator';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { SaveEInvoicingAccountDto } from './dto/e-invoicing-account.dto';
import type {
  EInvoiceResponse,
  EInvoicingResponse,
} from './dto/e-invoicing-response.dto';
import {
  DocumentRef,
  EInvoiceDocumentsService,
} from './e-invoice-documents.service';
import { EInvoiceExchangeService } from './e-invoice-exchange.service';
import { EInvoicingAccountService } from './e-invoicing-account.service';

/** The law asks for these documents, so a plan that ended does not stop them. */
@ApiTags('e-invoicing')
@ApiBearerAuth()
@Controller('e-invoicing')
export class EInvoicingController {
  constructor(
    private readonly accounts: EInvoicingAccountService,
    private readonly documents: EInvoiceDocumentsService,
    private readonly exchange: EInvoiceExchangeService,
  ) {}

  @Get()
  find(): Promise<EInvoicingResponse> {
    return this.accounts.find();
  }

  @Requires('settings.manage')
  @AllowedWhenReadOnly()
  @Put('account')
  save(@Body() dto: SaveEInvoicingAccountDto): Promise<EInvoicingResponse> {
    return this.accounts.save(dto);
  }

  @Requires('settings.manage')
  @AllowedWhenReadOnly()
  @Delete('account')
  disconnect(): Promise<EInvoicingResponse> {
    return this.accounts.disconnect();
  }

  @Requires('invoices.manage')
  @AllowedWhenReadOnly()
  @HttpCode(200)
  @Post('sync')
  sync(): Promise<JobSummary> {
    return this.exchange.sync();
  }

  @Get('invoices/:id')
  findInvoice(@Param('id', ParseIntPipe) id: number) {
    return this.documents.find({ kind: 'invoice', id });
  }

  @Get('invoices/:id/xml')
  downloadInvoice(@Param('id', ParseIntPipe) id: number) {
    return this.download({ kind: 'invoice', id });
  }

  @Requires('invoices.manage')
  @AllowedWhenReadOnly()
  @HttpCode(200)
  @Post('invoices/:id/send')
  sendInvoice(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<EInvoiceResponse> {
    return this.exchange.send({ kind: 'invoice', id });
  }

  @Requires('invoices.manage')
  @AllowedWhenReadOnly()
  @HttpCode(200)
  @Post('invoices/:id/payments/retry')
  retryPayments(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<EInvoiceResponse> {
    return this.exchange.retryPayments(id);
  }

  @Get('credit-notes/:id')
  findCreditNote(@Param('id', ParseIntPipe) id: number) {
    return this.documents.find({ kind: 'creditNote', id });
  }

  @Get('credit-notes/:id/xml')
  downloadCreditNote(@Param('id', ParseIntPipe) id: number) {
    return this.download({ kind: 'creditNote', id });
  }

  @Requires('invoices.manage')
  @AllowedWhenReadOnly()
  @HttpCode(200)
  @Post('credit-notes/:id/send')
  sendCreditNote(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<EInvoiceResponse> {
    return this.exchange.send({ kind: 'creditNote', id });
  }

  private async download(ref: DocumentRef): Promise<StreamableFile> {
    const { filename, xml } = await this.documents.getXml(ref);

    return new StreamableFile(xml, {
      type: 'application/xml',
      disposition: `attachment; filename="${filename}"`,
    });
  }
}
