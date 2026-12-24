import { Injectable, Logger } from '@nestjs/common';
import { InvoiceStatus, Prisma, SubscriptionStatus } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { errorMessage } from '../common/error.util';
import { BatchResult, processEach } from '../common/process-each';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';

/** Decides what a PAST_DUE subscription becomes once its debt is settled. */
@Injectable()
export class SubscriptionRecoveryService {
  private readonly logger = new Logger(SubscriptionRecoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /**
   * Called after a payment is committed. It never throws: a recovery problem
   * must not make a recorded payment look failed. The past due job retries it.
   */
  async recoverIfSettled(subscriptionId: number): Promise<void> {
    try {
      await this.recover(subscriptionId);
    } catch (e: unknown) {
      this.logger.error(
        `subscription recovery failed id=${subscriptionId}: ${errorMessage(e)}`,
      );
    }
  }

  async recoverAllSettled(): Promise<BatchResult> {
    const candidates = await this.prisma.subscription.findMany({
      where: this.settledPastDue(),
      select: { id: true },
      orderBy: { id: 'asc' },
    });

    return processEach(
      candidates,
      'subscription recovery',
      this.logger,
      ({ id }) => this.recover(id),
    );
  }

  private settledPastDue(): Prisma.SubscriptionWhereInput {
    return {
      tenantId: this.tenantContext.getTenantId(),
      status: SubscriptionStatus.PAST_DUE,
      invoices: {
        none: {
          status: InvoiceStatus.OVERDUE,
          amountPaid: { lt: this.prisma.invoice.fields.amountDue },
        },
      },
      // One that was set not to renew and whose last period is over is left to
      // the expiration job.
      NOT: { cancelAtPeriodEnd: true, currentPeriodEnd: { lt: new Date() } },
    };
  }

  private async recover(id: number): Promise<boolean> {
    const status = await this.prisma.$transaction(async (tx) => {
      // Subscription creation takes the same lock, so a replacement cannot
      // appear between the check and the update.
      await lockTenant(tx, this.tenantContext.getTenantId());

      const subscription = await tx.subscription.findFirst({
        where: { ...this.settledPastDue(), id },
        select: {
          customer: {
            select: {
              subscriptions: {
                where: { id: { gt: id } },
                orderBy: { id: 'asc' },
                take: 1,
                select: { createdAt: true },
              },
            },
          },
        },
      });

      if (!subscription) {
        return null;
      }

      // A replaced subscription never comes back, even when the replacement
      // has ended since.
      const [replacement] = subscription.customer.subscriptions;
      const data = replacement
        ? closedAsReplaced(replacement.createdAt)
        : { status: SubscriptionStatus.ACTIVE };
      const result = await tx.subscription.updateMany({
        where: { ...this.settledPastDue(), id },
        data,
      });

      return result.count === 0 ? null : data.status;
    });

    if (!status) {
      return false;
    }

    this.logger.log(`settled past due subscription id=${id} status=${status}`);
    await this.auditLogs.record({
      action:
        status === SubscriptionStatus.ACTIVE
          ? AuditLogAction.SubscriptionReactivated
          : AuditLogAction.SubscriptionCanceled,
      entityType: AuditLogEntityType.Subscription,
      entityId: id,
      metadata: {
        statusBefore: SubscriptionStatus.PAST_DUE,
        statusAfter: status,
        ...(status === SubscriptionStatus.CANCELED
          ? { reason: 'replaced' }
          : {}),
      },
    });

    return true;
  }
}

/** The invoices are not touched: what the customer owes is still due. */
export function closedAsReplaced(replacedAt: Date) {
  return {
    status: SubscriptionStatus.CANCELED,
    cancelAtPeriodEnd: false,
    canceledAt: replacedAt,
    endedAt: replacedAt,
  };
}
