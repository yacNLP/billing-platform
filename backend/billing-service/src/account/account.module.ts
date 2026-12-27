import { Module } from '@nestjs/common';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { AuthModule } from '../auth/auth.module';
import { TenantModule } from '../common/tenant/tenant.module';
import { EmailModule } from '../email/email.module';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { MyWorkspacesController } from './my-workspaces.controller';
import { MyWorkspacesService } from './my-workspaces.service';
import { TwoFactorController } from './two-factor.controller';

@Module({
  imports: [AuditLogsModule, AuthModule, EmailModule, TenantModule],
  controllers: [AccountController, MyWorkspacesController, TwoFactorController],
  providers: [AccountService, MyWorkspacesService],
})
export class AccountModule {}
