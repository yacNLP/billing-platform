import { Injectable, Logger } from '@nestjs/common';
import { InvoiceStatus, Prisma, SubscriptionStatus } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { errorMessage } from '../common/error.util';
import { BatchResult, processEach } from '../common/process-each';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';

/** Moves PAST_DUE subscriptions back to ACTIVE once their debt is settled. */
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
      await this.reactivate(subscriptionId);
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
      ({ id }) => this.reactivate(id),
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
      // A customer has at most one ACTIVE subscription. If they subscribed
      // again in the meantime, the old subscription stays PAST_DUE.
      customer: {
        subscriptions: { none: { status: SubscriptionStatus.ACTIVE } },
      },
    };
  }

  private async reactivate(id: number): Promise<boolean> {
    try {
      const result = await this.prisma.subscription.updateMany({
        where: { ...this.settledPastDue(), id },
        data: { status: SubscriptionStatus.ACTIVE },
      });

      if (result.count === 0) {
        return false;
      }
    } catch (e: unknown) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        this.logger.warn(
          `subscription id=${id} stays past due: its customer has another active subscription`,
        );
        return false;
      }

      throw e;
    }

    this.logger.log(`reactivated subscription id=${id}`);
    await this.auditLogs.record({
      action: AuditLogAction.SubscriptionReactivated,
      entityType: AuditLogEntityType.Subscription,
      entityId: id,
      metadata: {
        statusBefore: SubscriptionStatus.PAST_DUE,
        statusAfter: SubscriptionStatus.ACTIVE,
      },
    });

    return true;
  }
}
