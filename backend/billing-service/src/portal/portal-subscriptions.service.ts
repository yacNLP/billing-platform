import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { LIVE_STATUSES } from '../subscriptions/live-statuses';
import { BILLED_STATUSES } from '../subscriptions/subscription-billing.service';
import type { PeriodPrice } from '../subscriptions/subscription-terms';
import {
  SubscriptionsService,
  SubscriptionView,
} from '../subscriptions/subscriptions.service';
import { PortalPriceDto, PortalSubscriptionDto } from './dto/portal.dto';

/** The subscriptions of a customer, that they can end when the company agrees. */
@Injectable()
export class PortalSubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async findAll(customerId: number): Promise<PortalSubscriptionDto[]> {
    const [subscriptions, isAllowed] = await Promise.all([
      this.subscriptions.findByCustomer(customerId),
      this.canCancel(),
    ]);

    return subscriptions.map((subscription) =>
      toSubscription(subscription, isAllowed),
    );
  }

  /** At the end of the period, which is already billed. */
  async cancel(customerId: number, id: number): Promise<void> {
    await this.assertAllowed(customerId, id);
    await this.subscriptions.cancel(id, { cancelAtPeriodEnd: true });
  }

  async undoCancellation(customerId: number, id: number): Promise<void> {
    await this.assertAllowed(customerId, id);
    await this.subscriptions.undoCancellation(id);
  }

  private async assertAllowed(customerId: number, id: number): Promise<void> {
    const owned = await this.prisma.subscription.count({
      where: { id, customerId, tenantId: this.tenantContext.getTenantId() },
    });

    if (owned === 0) {
      throw new NotFoundException(`Subscription with id=${id} not found`);
    }

    if (!(await this.canCancel())) {
      throw new ForbiddenException(
        'Contact the company to end this subscription',
      );
    }
  }

  private async canCancel(): Promise<boolean> {
    const settings = await this.prisma.tenantSettings.findUnique({
      where: { tenantId: this.tenantContext.getTenantId() },
      select: { canCustomersCancel: true },
    });

    return settings?.canCustomersCancel ?? false;
  }
}

function toSubscription(
  subscription: SubscriptionView,
  isAllowed: boolean,
): PortalSubscriptionDto {
  const { cancelAtPeriodEnd, currentPeriodEnd, plan, status } = subscription;

  return {
    id: subscription.id,
    productName: plan.product.name,
    planName: plan.name,
    status,
    isUpcoming: subscription.isUpcoming,
    quantity: subscription.quantity,
    currency: subscription.currencySnapshot,
    interval: subscription.intervalSnapshot,
    intervalCount: subscription.intervalCountSnapshot,
    price: toPrice(subscription.price),
    nextPrice: subscription.nextPrice && toPrice(subscription.nextPrice),
    startDate: subscription.startDate,
    currentPeriodStart: subscription.currentPeriodStart,
    currentPeriodEnd,
    trialEnd: subscription.trialEnd,
    endedAt: subscription.endedAt,
    cancelAtPeriodEnd,
    canCancel:
      isAllowed && !cancelAtPeriodEnd && BILLED_STATUSES.includes(status),
    canUndoCancellation:
      isAllowed &&
      cancelAtPeriodEnd &&
      subscription.isCanceledByCustomer &&
      LIVE_STATUSES.includes(status) &&
      currentPeriodEnd > new Date(),
  };
}

function toPrice({ amount, discountAmount }: PeriodPrice): PortalPriceDto {
  return { amount, discountAmount };
}
