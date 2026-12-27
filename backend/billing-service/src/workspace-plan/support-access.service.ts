import { Injectable } from '@nestjs/common';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';

const HOUR_MS = 60 * 60 * 1000;

export type SupportAccessResponse = { expiresAt: Date | null };

/** Lets the staff of RevenueOps read the workspace, for a time. */
@Injectable()
export class SupportAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async find(): Promise<SupportAccessResponse> {
    const grant = await this.prisma.supportGrant.findFirst({
      where: this.active(),
      orderBy: { expiresAt: 'desc' },
    });

    return { expiresAt: grant?.expiresAt ?? null };
  }

  /** Replaces the previous one, so that a shorter time is really shorter. */
  async grant(hours: number): Promise<SupportAccessResponse> {
    const tenantId = this.tenantContext.getTenantId();
    const expiresAt = new Date(Date.now() + hours * HOUR_MS);

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      await tx.supportGrant.updateMany({
        where: this.active(),
        data: { revokedAt: new Date() },
      });
      await tx.supportGrant.create({
        data: {
          tenantId,
          grantedByUserId: this.tenantContext.getActorUserId(),
          expiresAt,
        },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.SupportAccessGranted,
          entityType: AuditLogEntityType.Workspace,
          entityId: tenantId,
          metadata: { hours, expiresAt: expiresAt.toISOString() },
        },
      ]);
    });

    return { expiresAt };
  }

  /** Ends at once, even in the middle of a visit. */
  async revoke(): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.supportGrant.updateMany({
        where: this.active(),
        data: { revokedAt: new Date() },
      });

      if (count > 0) {
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.SupportAccessRevoked,
            entityType: AuditLogEntityType.Workspace,
            entityId: tenantId,
          },
        ]);
      }
    });
  }

  private active() {
    return {
      tenantId: this.tenantContext.getTenantId(),
      revokedAt: null,
      expiresAt: { gt: new Date() },
    };
  }
}
