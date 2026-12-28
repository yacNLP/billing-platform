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
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Requires } from '../auth/requires.decorator';
import {
  DraftVersionDto,
  InvoiceDraftDto,
  UpdateInvoiceDraftDto,
} from './dto/invoice-draft.dto';
import { InvoiceDraftsService } from './invoice-drafts.service';
import { sendPdf } from './send-pdf';

@ApiTags('invoices')
@ApiBearerAuth()
@Requires('invoices.manage')
@Controller('invoice-drafts')
export class InvoiceDraftsController {
  constructor(private readonly drafts: InvoiceDraftsService) {}

  @Get()
  findAll() {
    return this.drafts.findAll();
  }

  @Post()
  create(@Body() dto: InvoiceDraftDto) {
    return this.drafts.create(dto);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.drafts.findOne(id);
  }

  @Get(':id/pdf')
  async preview(
    @Param('id', ParseIntPipe) id: number,
    @Res() response: Response,
  ) {
    sendPdf(response, await this.drafts.preview(id));
  }

  @Put(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateInvoiceDraftDto,
  ) {
    return this.drafts.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Query() { version }: DraftVersionDto,
  ) {
    return this.drafts.remove(id, version);
  }

  @Post(':id/issue')
  issue(
    @Param('id', ParseIntPipe) id: number,
    @Body() { version }: DraftVersionDto,
  ) {
    return this.drafts.issue(id, version);
  }
}
