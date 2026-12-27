import { Controller, Get, Header, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HiddenFromSupport } from '../auth/access.decorators';
import { Requires } from '../auth/requires.decorator';
import { CsvExportsService } from './csv-exports.service';
import {
  ExportInvoicesQueryDto,
  ExportPaymentsQueryDto,
} from './dto/export-query.dto';
import { WorkspaceArchiveService } from './workspace-archive.service';

/** For the admins only: a file leaves the application with personal data. */
@ApiTags('exports')
@ApiBearerAuth()
@Requires('data.export')
@HiddenFromSupport()
@Controller('exports')
export class DataExportController {
  constructor(
    private readonly csvExports: CsvExportsService,
    private readonly archive: WorkspaceArchiveService,
  ) {}

  @Header('Cache-Control', 'no-store')
  @Get('customers')
  customers(): Promise<StreamableFile> {
    return this.csvExports.exportCustomers();
  }

  @Header('Cache-Control', 'no-store')
  @Get('invoices')
  invoices(@Query() query: ExportInvoicesQueryDto): Promise<StreamableFile> {
    return this.csvExports.exportInvoices(query);
  }

  @Header('Cache-Control', 'no-store')
  @Get('payments')
  payments(@Query() query: ExportPaymentsQueryDto): Promise<StreamableFile> {
    return this.csvExports.exportPayments(query);
  }

  @Header('Cache-Control', 'no-store')
  @Requires('workspace.manage')
  @Get('workspace')
  workspace(): Promise<StreamableFile> {
    return this.archive.create();
  }
}
