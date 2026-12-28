import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { AuthModule } from '../auth/auth.module';
import { TenantModule } from '../common/tenant/tenant.module';
import { NumberingController } from './numbering.controller';
import { NumberingService } from './numbering.service';

@Module({
  imports: [AuthModule, TenantModule, AuditLogsModule],
  controllers: [NumberingController],
  providers: [NumberingService],
})
export class NumberingModule {}
