import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { isPasswordValid } from '../auth/password';
import { OpenCheckoutsService } from '../stripe/open-checkouts.service';
import { SessionsService } from '../auth/sessions.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { PlatformBillingService } from '../workspace-plan/platform-billing.service';
import { CloseWorkspaceDto } from './dto/close-workspace.dto';

@Injectable()
export class WorkspaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly sessions: SessionsService,
    private readonly openCheckouts: OpenCheckoutsService,
    private readonly platformBilling: PlatformBillingService,
  ) {}

  /**
   * Stops everything: nobody signs in, nothing is billed nor sent. Nothing is
   * deleted, since the company has to keep its invoices, so it can be opened
   * again. Deleting the data is another decision, made outside the application.
   */
  async close(dto: CloseWorkspaceDto): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: this.tenantContext.getActorUserId() },
    });
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      include: { settings: { select: { companyName: true } } },
    });

    if (!(await isPasswordValid(dto.currentPassword, user.password))) {
      throw new BadRequestException('The current password is not correct');
    }

    const name = tenant.settings?.companyName ?? tenant.name;

    if (dto.companyName.trim() !== name.trim()) {
      throw new ConflictException(
        'The name does not match the workspace to close',
      );
    }

    // First: a company that leaves must never go on paying RevenueOps.
    await this.platformBilling.cancelNow(tenantId);
    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      await tx.tenant.update({
        where: { id: tenantId },
        data: { closedAt: new Date() },
      });
      // The members stay signed in to their other workspaces. A session opened at
      // the same time gives nothing: each request checks that this one is open.
      await this.sessions.revoke(
        { OR: [{ tenantId }, { tenantId: null, user: { tenantId } }] },
        tx,
      );
      await tx.supportGrant.updateMany({
        where: { tenantId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.invitation.deleteMany({ where: { tenantId } });
      await tx.jobRun.deleteMany({ where: { tenantId, status: 'QUEUED' } });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.WorkspaceClosed,
          entityType: AuditLogEntityType.Workspace,
          entityId: tenantId,
        },
      ]);
    });
    await this.openCheckouts.closeAll(tenantId);
  }
}
