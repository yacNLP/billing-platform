import { Module } from '@nestjs/common';
import { TenantModule } from '../common/tenant/tenant.module';
import { AnalyticsController } from './analytics.controller';
import { MrrSnapshotsService } from './mrr-snapshots.service';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [TenantModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService, MrrSnapshotsService],
  exports: [MrrSnapshotsService],
})
export class AnalyticsModule {}
