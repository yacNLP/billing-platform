import { Injectable } from '@nestjs/common';
import type { WorkspacePlanStatus } from '@prisma/client';
import { isEffectiveOwner } from '../auth/workspace-owner';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { StripeClient } from '../stripe/stripe-client.service';
import { OffersService, PublicOffer } from './offers.service';
import { PlatformBillingService } from './platform-billing.service';
import { getWorkspaceAccess, WorkspaceAccess } from './workspace-access';
import { countUsage, WorkspaceUsage } from './workspace-limits';

export type WorkspacePlanResponse = WorkspaceAccess & {
  status: WorkspacePlanStatus;
  offer: PublicOffer | null;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  /** The subscription was canceled, and stops then. */
  endsAt: Date | null;
  usage: WorkspaceUsage;
  /** What the owner can subscribe to now. */
  offers: PublicOffer[];
  canSubscribe: boolean;
  canManage: boolean;
  hasSubscription: boolean;
};

/** The subscription of the current company to RevenueOps. */
@Injectable()
export class WorkspacePlanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly offers: OffersService,
    private readonly billing: PlatformBillingService,
    private readonly stripe: StripeClient,
  ) {}

  async find(): Promise<WorkspacePlanResponse> {
    const tenantId = this.tenantContext.getTenantId();
    const [plan, usage, publicOffers, member] = await Promise.all([
      this.prisma.workspacePlan.findUnique({
        where: { tenantId },
        include: { offer: true },
      }),
      countUsage(this.prisma, tenantId),
      this.offers.findPublic(),
      // None for the staff that reads the workspace.
      this.prisma.membership.findUnique({
        where: {
          tenantId_userId: {
            tenantId,
            userId: this.tenantContext.getActorUserId(),
          },
        },
      }),
    ]);
    const isOwner =
      member !== null &&
      (await isEffectiveOwner(this.prisma, tenantId, member));
    const hasSubscription = Boolean(plan?.stripeSubscriptionId);

    return {
      ...getWorkspaceAccess(plan),
      status: plan?.status ?? 'PILOT',
      offer: plan?.offer ? toPublicOffer(plan.offer) : null,
      trialEndsAt: plan?.status === 'TRIALING' ? plan.trialEndsAt : null,
      currentPeriodEnd: hasSubscription ? plan!.currentPeriodEnd : null,
      endsAt: plan?.endsAt ?? null,
      usage,
      offers: publicOffers,
      canSubscribe: isOwner && !hasSubscription && this.stripe.canSellPlans,
      // The invoices of the past stay in the portal.
      canManage:
        isOwner && Boolean(plan?.stripeCustomerId) && this.stripe.canSellPlans,
      hasSubscription,
    };
  }

  async startCheckout(offerId: number): Promise<{ url: string }> {
    return this.billing.startCheckout(
      this.tenantContext.getTenantId(),
      offerId,
      await this.findActor(),
    );
  }

  async openPortal(): Promise<{ url: string }> {
    const { locale } = await this.findActor();

    return this.billing.openPortal(this.tenantContext.getTenantId(), locale);
  }

  /** After a return from Stripe, which can be faster than its events. */
  async refresh(): Promise<WorkspacePlanResponse> {
    await this.billing.sync(this.tenantContext.getTenantId());

    return this.find();
  }

  private findActor(): Promise<{ email: string; locale: string }> {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: this.tenantContext.getActorUserId() },
      select: { email: true, locale: true },
    });
  }
}

function toPublicOffer(offer: PublicOffer): PublicOffer {
  const {
    amount,
    code,
    currency,
    description,
    descriptionEn,
    id,
    interval,
    maxCustomers,
    maxMembers,
    name,
    trialDays,
  } = offer;

  return {
    amount,
    code,
    currency,
    description,
    descriptionEn,
    id,
    interval,
    maxCustomers,
    maxMembers,
    name,
    trialDays,
  };
}
