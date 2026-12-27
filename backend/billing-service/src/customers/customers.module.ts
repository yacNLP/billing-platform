import { Module } from '@nestjs/common';
import { CustomerImportService } from './customer-import.service';
import { CustomerPrivacyService } from './customer-privacy.service';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { TenantModule } from 'src/common/tenant/tenant.module';

@Module({
  imports: [TenantModule],
  controllers: [CustomersController],
  providers: [CustomersService, CustomerImportService, CustomerPrivacyService],
})
export class CustomersModule {}
