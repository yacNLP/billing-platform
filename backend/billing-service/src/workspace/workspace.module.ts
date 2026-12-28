import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TenantModule } from '../common/tenant/tenant.module';
import { StripeClientModule } from '../stripe/stripe-client.module';
import { WorkspacePlanModule } from '../workspace-plan/workspace-plan.module';
import { WorkspaceController } from './workspace.controller';
import { WorkspaceSecurityController } from './workspace-security.controller';
import { WorkspaceTermsController } from './workspace-terms.controller';
import { WorkspaceService } from './workspace.service';

@Module({
  imports: [AuthModule, StripeClientModule, TenantModule, WorkspacePlanModule],
  controllers: [
    WorkspaceController,
    WorkspaceSecurityController,
    WorkspaceTermsController,
  ],
  providers: [WorkspaceService],
})
export class WorkspaceModule {}
