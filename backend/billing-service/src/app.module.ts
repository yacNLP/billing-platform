import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';

import { AppController } from './app.controller';
import { ProductsModule } from './products/products.module';
import { CustomersModule } from './customers/customers.module';
import { PlansModule } from './plans/plans.module';
import { TenantModule } from './common/tenant/tenant.module';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma.module';
import { AccountingModule } from './accounting/accounting.module';
import { SubscriptionChangesModule } from './subscription-changes/subscription-changes.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { InvoicesModule } from './invoices/invoices.module';
import { PaymentsModule } from './payments/payments.module';
import { OnlinePaymentsModule } from './online-payments/online-payments.module';
import { PortalModule } from './portal/portal.module';
import { AdminJobsModule } from './admin-jobs/admin-jobs.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { AuditLogsModule } from './audit-logs/audit-logs.module';
import { RevenueActionsModule } from './revenue-actions/revenue-actions.module';
import { NumberingModule } from './numbering/numbering.module';
import { TenantSettingsModule } from './tenant-settings/tenant-settings.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { AccountModule } from './account/account.module';
import { TeamModule } from './team/team.module';
import { DataExportModule } from './data-export/data-export.module';
import { EInvoicingModule } from './e-invoicing/e-invoicing.module';
import { WorkspaceModule } from './workspace/workspace.module';
import { DemoModule } from './demo/demo.module';

import { ApiExceptionFilter } from './common/filters/api-exception.filter';
import { JwtAuthGuard } from './auth/jwt.guard';
import { UserThrottlerGuard } from './auth/user-throttler.guard';
import { TenantGuard } from './common/tenant/tenant.guard';
import { PermissionsGuard } from './auth/permissions.guard';
import { AccessGuard } from './auth/access.guard';
import { PlatformModule } from './platform/platform.module';
import { WorkspacePlanModule } from './workspace-plan/workspace-plan.module';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    TenantModule,
    CustomersModule,
    ProductsModule,
    PlansModule,
    SubscriptionsModule,
    SubscriptionChangesModule,
    AccountingModule,
    InvoicesModule,
    PaymentsModule,
    OnlinePaymentsModule,
    PortalModule,
    AdminJobsModule,
    AnalyticsModule,
    AuditLogsModule,
    RevenueActionsModule,
    TenantSettingsModule,
    NumberingModule,
    OnboardingModule,
    TeamModule,
    AccountModule,
    DataExportModule,
    EInvoicingModule,
    WorkspaceModule,
    WorkspacePlanModule,
    PlatformModule,
    DemoModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: UserThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: TenantGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AccessGuard,
    },
  ],
})
export class AppModule {}
