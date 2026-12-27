import { Module } from '@nestjs/common';
import { TenantModule } from '../common/tenant/tenant.module';
import { AnalyticsController } from './analytics.controller';
import { MrrSnapshotsService } from './mrr-snapshots.service';
import { AnalyticsService } from './analytics.service';
import { AgingReportService } from './aging-report.service';
import { MrrReportService } from './mrr-report.service';
import { RevenueReportService } from './revenue-report.service';

@Module({
  imports: [TenantModule],
  controllers: [AnalyticsController],
  providers: [
    AnalyticsService,
    AgingReportService,
    MrrReportService,
    MrrSnapshotsService,
    RevenueReportService,
  ],
  exports: [MrrSnapshotsService],
})
export class AnalyticsModule {}
