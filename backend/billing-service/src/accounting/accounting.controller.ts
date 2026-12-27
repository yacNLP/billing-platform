import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AllowedWhenReadOnly,
  HiddenFromSupport,
} from '../auth/access.decorators';
import { Requires } from '../auth/requires.decorator';
import { AccountingService } from './accounting.service';
import {
  AccountingPeriodDto,
  CreateAccountingExportDto,
  UpdateAccountingSettingsDto,
} from './dto/accounting.dto';

@ApiTags('accounting')
@ApiBearerAuth()
@Requires('accounting.manage')
@HiddenFromSupport()
@Controller('accounting')
export class AccountingController {
  constructor(private readonly accounting: AccountingService) {}

  @Get('settings')
  getSettings() {
    return this.accounting.getSettings();
  }

  @Put('settings')
  updateSettings(@Body() dto: UpdateAccountingSettingsDto) {
    return this.accounting.updateSettings(dto);
  }

  @Get('preview')
  preview(@Query() period: AccountingPeriodDto) {
    return this.accounting.preview(period);
  }

  @Get('exports')
  findAll() {
    return this.accounting.findAll();
  }

  /** A company that leaves still has its accounts to do. */
  @AllowedWhenReadOnly()
  @Post('exports')
  create(@Body() dto: CreateAccountingExportDto) {
    return this.accounting.create(dto);
  }

  @Header('Cache-Control', 'no-store')
  @Get('exports/:id/file')
  download(@Param('id', ParseIntPipe) id: number): Promise<StreamableFile> {
    return this.accounting.download(id);
  }
}
