import { Module } from '@nestjs/common';
import { TenantModule } from '../common/tenant/tenant.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { CsvExportsService } from './csv-exports.service';
import { DataExportController } from './data-export.controller';
import { WorkspaceArchiveService } from './workspace-archive.service';

@Module({
  imports: [TenantModule, InvoicesModule],
  controllers: [DataExportController],
  providers: [CsvExportsService, WorkspaceArchiveService],
})
export class DataExportModule {}
