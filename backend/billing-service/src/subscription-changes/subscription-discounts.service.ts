import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { discountFrom } from '../subscriptions/discount-dates';
import type { DiscountDto } from '../subscriptions/dto/subscription-price.dto';
import {
  assertBillable,
  nextPeriodStart,
  priceOf,
  withWaitingChange,
} from '../subscriptions/subscription-terms';
import {
  assertRenews,
  type ChangeableSubscription,
  findChangeable,
} from './changeable-subscription';

/** The discounts count from the next period: an issued invoice never changes. */
@Injectable()
export class SubscriptionDiscountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /** Replaces the discount of the next periods. */
  async set(id: number, dto: DiscountDto): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const subscription = await findChangeable(tx, tenantId, id);
      const startsAt = this.nextPeriodOf(subscription);
      const terms = withWaitingChange(subscription);
      const discount = discountFrom(terms, dto, startsAt);
      assertBillable(priceOf({ ...terms, discounts: [discount] }, startsAt));

      await this.endFrom(tx, id, startsAt);
      await tx.subscriptionDiscount.create({
        data: {
          ...discount,
          tenantId,
          subscriptionId: id,
          createdByUserId: this.tenantContext.getActorUserId(),
        },
      });
      await this.record(tx, id, AuditLogAction.SubscriptionDiscountSet, {
        rate: discount.rate,
        amount: discount.amount,
        effectiveAt: startsAt.toISOString(),
        endsAt: discount.endsAt?.toISOString() ?? null,
      });
    });
  }

  async end(id: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const subscription = await findChangeable(tx, tenantId, id);
      const endsAt = this.nextPeriodOf(subscription);

      if ((await this.endFrom(tx, id, endsAt)) === 0) {
        throw new ConflictException(
          'This subscription has no discount on its next periods',
        );
      }

      await this.record(tx, id, AuditLogAction.SubscriptionDiscountEnded, {
        effectiveAt: endsAt.toISOString(),
      });
    });
  }

  private nextPeriodOf(subscription: ChangeableSubscription): Date {
    const startsAt = nextPeriodStart(subscription);

    // One that did not start yet still has its first period.
    if (startsAt >= subscription.currentPeriodEnd) {
      assertRenews(subscription);
    }

    return startsAt;
  }

  /** One that would have started that day never counts: it ends as it starts. */
  private async endFrom(
    tx: Prisma.TransactionClient,
    subscriptionId: number,
    date: Date,
  ): Promise<number> {
    const { count } = await tx.subscriptionDiscount.updateMany({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        subscriptionId,
        OR: [{ endsAt: null }, { endsAt: { gt: date } }],
      },
      data: { endsAt: date },
    });

    return count;
  }

  private async record(
    tx: Prisma.TransactionClient,
    entityId: number,
    action: AuditLogAction,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    await this.auditLogs.recordIn(tx, [
      {
        action,
        entityType: AuditLogEntityType.Subscription,
        entityId,
        metadata,
      },
    ]);
  }
}
