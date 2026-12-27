import { Module } from '@nestjs/common';
import { TenantModule } from '../common/tenant/tenant.module';
import { AccountingController } from './accounting.controller';
import { AccountingService } from './accounting.service';
import { JournalReader } from './journal-reader.service';

@Module({
  imports: [TenantModule],
  controllers: [AccountingController],
  providers: [AccountingService, JournalReader],
})
export class AccountingModule {}
