import { Injectable, Logger } from '@nestjs/common';
import { InvoiceStatus, SubscriptionStatus } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { errorMessage } from '../common/error.util';
import { BatchResult, processEach } from '../common/process-each';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { findReplacedSubscriptionIds } from './replaced-subscriptions';
import { SubscriptionStatusService } from './subscription-status.service';

/**
 * Moves a PAST_DUE subscription back to ACTIVE once its debt is settled. A
 * SUSPENDED one is never concerned: only an admin confirms a resumption.
 */
@Injectable()
export class SubscriptionRecoveryService {
  private readonly logger = new Logger(SubscriptionRecoveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly subscriptionStatus: SubscriptionStatusService,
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

  private settledPastDue() {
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

  private recover(id: number): Promise<boolean> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      // Subscription creation takes the same lock, so a replacement cannot
      // appear between the check and the update.
      await lockTenant(tx, tenantId);

      // A replaced subscription never comes back, even when the replacement
      // has ended since.
      const replacedIds = await findReplacedSubscriptionIds(tx, tenantId);

      if (replacedIds.includes(id)) {
        return false;
      }

      const changed = await this.subscriptionStatus.change(tx, [id], {
        where: this.settledPastDue(),
        data: { status: SubscriptionStatus.ACTIVE },
        action: AuditLogAction.SubscriptionReactivated,
        effectiveAt: new Date(),
      });

      return changed > 0;
    });
  }
}
