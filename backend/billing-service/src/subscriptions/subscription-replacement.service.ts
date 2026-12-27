import { ConflictException, Injectable } from '@nestjs/common';
import {
  Prisma,
  SubscriptionStatus,
  SuspensionEndReason,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { assertConfirmed, confirmationOf } from '../common/confirmation';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { nextPeriods, TERMS } from './subscription-terms';
import { getOutstandingDebts, OutstandingDebt } from './outstanding-debt';
import { Contract, liveContract } from './live-statuses';
import { MAX_PERIODS_PER_RUN } from './subscription-billing.service';
import { SubscriptionStatusService } from './subscription-status.service';

export type ReplacedSubscription = {
  id: number;
  planName: string;
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
  /** Periods already started that would never be billed, 12 at most. */
  unbilledPeriods: number;
  /** Stays due after the replacement. */
  outstanding: OutstandingDebt[];
};

export type ReplacementPreview = Contract & {
  subscriptions: ReplacedSubscription[];
  /** Null when there is nothing to replace, so nothing to confirm. */
  confirmation: string | null;
};

const REPLACEABLE_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.PAST_DUE,
  SubscriptionStatus.SUSPENDED,
];

/**
 * A new subscription ends the late or suspended one of the customer to the same
 * product for good, so an admin has to see and confirm it. Those to other
 * products go on.
 */
@Injectable()
export class SubscriptionReplacementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly subscriptionStatus: SubscriptionStatusService,
  ) {}

  preview(contract: Contract): Promise<ReplacementPreview> {
    return this.computePreview(this.prisma, contract);
  }

  /**
   * Returns the subscriptions to close, under the lock of the tenant. They are
   * set aside at once: the database refuses the new one next to them.
   */
  async confirm(
    tx: Prisma.TransactionClient,
    contract: Contract,
    confirmation: string | undefined,
  ): Promise<ReplacedSubscription[]> {
    const active = await tx.subscription.findFirst({
      where: {
        ...liveContract(this.tenantContext.getTenantId(), contract),
        status: SubscriptionStatus.ACTIVE,
      },
      select: { id: true },
    });

    if (active) {
      throw new ConflictException(
        'Customer already has an active subscription to this product',
      );
    }

    const preview = await this.computePreview(tx, contract);

    if (preview.confirmation === null) {
      return [];
    }

    if (confirmation === undefined) {
      throw new ConflictException(
        'Customer has a past due or suspended subscription to this product. Confirm its replacement first.',
      );
    }

    assertConfirmed(preview.confirmation, confirmation);
    await tx.subscription.updateMany({
      where: { id: { in: preview.subscriptions.map(({ id }) => id) } },
      data: { isReplaced: true },
    });

    return preview.subscriptions;
  }

  async close(
    tx: Prisma.TransactionClient,
    replaced: ReplacedSubscription[],
    replacedBy: number,
  ): Promise<void> {
    const now = new Date();

    await this.subscriptionStatus.change(
      tx,
      replaced.map(({ id }) => id),
      {
        where: { status: REPLACEABLE_STATUSES },
        data: {
          status: SubscriptionStatus.CANCELED,
          cancelAtPeriodEnd: false,
          canceledAt: now,
          endedAt: now,
        },
        action: AuditLogAction.SubscriptionCanceled,
        effectiveAt: now,
        metadata: { reason: 'replaced', replacedBy },
      },
      SuspensionEndReason.REPLACED,
    );
  }

  private async computePreview(
    client: Prisma.TransactionClient,
    { customerId, productId }: Contract,
  ): Promise<ReplacementPreview> {
    const tenantId = this.tenantContext.getTenantId();
    const existing = await client.subscription.findMany({
      where: {
        ...liveContract(tenantId, { customerId, productId }),
        status: { in: REPLACEABLE_STATUSES },
      },
      include: { ...TERMS, plan: { select: { name: true } } },
      orderBy: { id: 'asc' },
    });
    const now = new Date();
    const subscriptions: ReplacedSubscription[] = [];

    for (const subscription of existing) {
      const { id, plan, status, currentPeriodEnd } = subscription;
      const isBilled =
        status === SubscriptionStatus.PAST_DUE &&
        !subscription.isReplaced &&
        !subscription.cancelAtPeriodEnd;

      subscriptions.push({
        id,
        planName: plan.name,
        status,
        currentPeriodEnd,
        unbilledPeriods: isBilled
          ? nextPeriods(subscription, now, MAX_PERIODS_PER_RUN).length
          : 0,
        outstanding: await getOutstandingDebts(client, tenantId, id),
      });
    }

    return {
      customerId,
      productId,
      subscriptions,
      confirmation:
        subscriptions.length > 0 ? confirmationOf(subscriptions) : null,
    };
  }
}
