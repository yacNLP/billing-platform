import { Injectable, Logger } from '@nestjs/common';
import { InvoiceStatus, Prisma, SubscriptionStatus } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { errorMessage } from '../common/error.util';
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
      await this.recover({ id: subscriptionId });
    } catch (e: unknown) {
      this.logger.error(
        `subscription recovery failed id=${subscriptionId}: ${errorMessage(e)}`,
      );
    }
  }

  async recoverAllSettled(): Promise<number> {
    return this.recover({});
  }

  private async recover(
    filter: Pick<Prisma.SubscriptionWhereInput, 'id'>,
  ): Promise<number> {
    const tenantId = this.tenantContext.getTenantId();
    const settled: Prisma.SubscriptionWhereInput = {
      tenantId,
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

    const candidates = await this.prisma.subscription.findMany({
      where: { ...settled, ...filter },
      select: { id: true },
      orderBy: { id: 'asc' },
    });

    let recovered = 0;

    for (const { id } of candidates) {
      if (await this.reactivate(id, settled)) {
        recovered += 1;
      }
    }

    return recovered;
  }

  private async reactivate(
    id: number,
    settled: Prisma.SubscriptionWhereInput,
  ): Promise<boolean> {
    try {
      const result = await this.prisma.subscription.updateMany({
        where: { ...settled, id },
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
