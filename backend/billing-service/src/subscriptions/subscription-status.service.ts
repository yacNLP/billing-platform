import { Injectable } from '@nestjs/common';
import {
  Prisma,
  SubscriptionStatus,
  SuspensionEndReason,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantContext } from '../common/tenant/tenant.context';

type Transition = {
  /** Must also match, in addition to the id and the tenant. */
  where: Omit<Prisma.SubscriptionWhereInput, 'id' | 'tenantId' | 'status'> & {
    status: SubscriptionStatus | SubscriptionStatus[];
  };
  data: Omit<Prisma.SubscriptionUpdateManyMutationInput, 'status'> & {
    status: SubscriptionStatus;
  };
  action: AuditLogAction;
  /** When the change took effect, which can be before it was recorded. */
  effectiveAt: Date;
  metadata?: Prisma.InputJsonObject;
};

const LAST_SUSPENSION_REASONS: Partial<
  Record<SubscriptionStatus, SuspensionEndReason>
> = {
  CANCELED: SuspensionEndReason.CANCELED,
  EXPIRED: SuspensionEndReason.EXPIRED,
};

/** The only way to change the status of subscriptions that already exist. */
@Injectable()
export class SubscriptionStatusService {
  constructor(
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /**
   * Changes the status and writes its history in the same transaction: either
   * both are saved or none. Returns the number of changed subscriptions, which
   * is lower than expected when another operation changed them first.
   */
  async change(
    tx: Prisma.TransactionClient,
    ids: number[],
    { where, data, action, effectiveAt, metadata }: Transition,
    suspensionEndReason = LAST_SUSPENSION_REASONS[data.status],
  ): Promise<number> {
    const tenantId = this.tenantContext.getTenantId();
    const { status, ...conditions } = where;
    let changed = 0;

    // By status, so that the history records the one that really changed.
    for (const statusBefore of [status].flat()) {
      const rows = await tx.subscription.updateManyAndReturn({
        where: {
          ...conditions,
          id: { in: ids },
          tenantId,
          status: statusBefore,
        },
        data,
        select: { id: true },
      });

      if (rows.length === 0) {
        continue;
      }

      changed += rows.length;

      // There is no next period for them to wait for.
      if (LAST_SUSPENSION_REASONS[data.status]) {
        await tx.subscriptionChange.updateMany({
          where: {
            tenantId,
            subscriptionId: { in: rows.map(({ id }) => id) },
            appliedAt: null,
            canceledAt: null,
          },
          data: { canceledAt: new Date() },
        });
      }

      if (
        statusBefore === SubscriptionStatus.SUSPENDED &&
        suspensionEndReason
      ) {
        await tx.subscriptionSuspension.updateMany({
          where: {
            tenantId,
            subscriptionId: { in: rows.map(({ id }) => id) },
            endedAt: null,
          },
          data: {
            endedAt: effectiveAt,
            endReason: suspensionEndReason,
            endedByUserId: this.tenantContext.getAuditActorUserId(),
          },
        });
      }

      await this.auditLogs.recordIn(
        tx,
        rows.map(({ id }) => ({
          action,
          entityType: AuditLogEntityType.Subscription,
          entityId: id,
          metadata: {
            statusBefore,
            statusAfter: data.status,
            effectiveAt: effectiveAt.toISOString(),
            ...metadata,
          },
        })),
      );
    }

    return changed;
  }
}
