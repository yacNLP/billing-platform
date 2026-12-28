import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TenantModule } from '../common/tenant/tenant.module';
import { DocumentLookController } from './document-look.controller';
import { DocumentLookService } from './document-look.service';
import { TenantSettingsController } from './tenant-settings.controller';
import { TenantSettingsService } from './tenant-settings.service';

@Module({
  imports: [AuthModule, TenantModule],
  controllers: [TenantSettingsController, DocumentLookController],
  providers: [TenantSettingsService, DocumentLookService],
  exports: [TenantSettingsService],
})
export class TenantSettingsModule {}
