import { Module } from '@nestjs/common';
import { TenantWork } from './tenant-work';
import { TenantContext } from './tenant.context';

@Module({
  providers: [TenantWork, TenantContext],
  exports: [TenantWork, TenantContext],
})
export class TenantModule {}
