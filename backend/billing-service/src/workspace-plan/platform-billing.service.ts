import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Offer, Prisma, WorkspacePlan } from '@prisma/client';
import type Stripe from 'stripe';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { getFrontendUrl } from '../config/env';
import { reportError } from '../monitoring/error-reporting';
import { PrismaService } from '../prisma.service';
import { StripeClient } from '../stripe/stripe-client.service';

const HOUR_MS = 60 * 60 * 1000;
const CHECKOUT_MINUTES = 31;
/** Stripe refuses a trial that ends sooner than 48 hours after the checkout. */
const SHORTEST_TRIAL_MS = 49 * HOUR_MS;
/** The calls to Stripe are made while the plan is locked. */
const TRANSACTION = { maxWait: 10_000, timeout: 60_000 };

type LiveStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE';

/** Not those that never began, nor those that are over. */
const LIVE: Partial<Record<Stripe.Subscription.Status, LiveStatus>> = {
  trialing: 'TRIALING',
  active: 'ACTIVE',
  past_due: 'PAST_DUE',
  unpaid: 'PAST_DUE',
  paused: 'PAST_DUE',
};

/**
 * The subscription of a company to RevenueOps, with Stripe Billing on the
 * account of RevenueOps. Nothing here concerns the customers of the company.
 */
@Injectable()
export class PlatformBillingService {
  private readonly logger = new Logger(PlatformBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeClient,
  ) {}

  /** The page of Stripe where the owner subscribes to an offer. */
  async startCheckout(
    tenantId: number,
    offerId: number,
    { email, locale }: { email: string; locale: string },
  ): Promise<{ url: string }> {
    return this.withPlan(tenantId, async (tx, before) => {
      // One page at a time: two of them could make two subscriptions.
      await this.closeCheckout(before);
      const plan = await this.syncIn(tx, before);

      if (plan.stripeSubscriptionId) {
        throw new ConflictException(
          'This workspace already has a subscription: change it instead',
        );
      }

      const offer = await tx.offer.findFirst({
        where: { id: offerId, isPublic: true, stripePriceId: { not: null } },
      });

      if (!offer) {
        throw new NotFoundException('This offer is not available any more');
      }

      const customer =
        plan.stripeCustomerId ??
        (await this.createCustomer(tx, tenantId, email));

      const session = await this.stripe.ask('plan checkout', (api) =>
        api.checkout.sessions.create(
          checkoutParams(tenantId, customer, offer.stripePriceId!, {
            locale,
            trialEndsAt: plan.status === 'TRIALING' ? plan.trialEndsAt : null,
          }),
        ),
      );
      await tx.workspacePlan.update({
        where: { tenantId },
        data: { stripeCustomerId: customer, checkoutSessionId: session.id },
      });

      return { url: session.url! };
    });
  }

  /** The page of Stripe for the card, the invoices, the offer and the end. */
  async openPortal(tenantId: number, locale: string): Promise<{ url: string }> {
    const plan = await this.prisma.workspacePlan.findUnique({
      where: { tenantId },
    });

    if (!plan?.stripeCustomerId) {
      throw new ConflictException('This workspace has no subscription');
    }

    const { url } = await this.stripe.ask('plan portal', (api) =>
      api.billingPortal.sessions.create({
        customer: plan.stripeCustomerId!,
        locale: locale === 'en' ? 'en' : 'fr',
        return_url: `${getFrontendUrl()}/settings/plan`,
      }),
    );

    return { url };
  }

  /** Before a workspace closes, so that nobody pays for it any more. */
  async cancelNow(tenantId: number): Promise<void> {
    const existing = await this.prisma.workspacePlan.findUnique({
      where: { tenantId },
    });

    if (!existing?.stripeCustomerId) {
      return;
    }

    await this.withPlan(tenantId, async (tx, before) => {
      await this.closeCheckout(before);
      const { stripeSubscriptionId } = await this.syncIn(tx, before);

      if (stripeSubscriptionId) {
        await this.stripe.ask('plan cancellation', (api) =>
          api.subscriptions.cancel(stripeSubscriptionId),
        );
      }
    });
    await this.sync(tenantId);
  }

  async handle(event: Stripe.Event): Promise<void> {
    if (event.livemode !== this.stripe.isLive) {
      return;
    }

    const { customer } = event.data.object as {
      customer?: string | { id: string } | null;
    };
    const stripeCustomerId =
      typeof customer === 'string' ? customer : customer?.id;
    const plan = stripeCustomerId
      ? await this.prisma.workspacePlan.findUnique({
          where: { stripeCustomerId },
        })
      : null;

    if (plan) {
      await this.sync(plan.tenantId);
    }
  }

  /**
   * Brings the plan to the state that Stripe gives now. An event only says when
   * to look, so the order in which they come does not matter.
   */
  async sync(tenantId: number): Promise<void> {
    if (this.stripe.isEnabled) {
      await this.withPlan(tenantId, (tx, plan) => this.syncIn(tx, plan));
    }
  }

  private async syncIn(
    tx: Prisma.TransactionClient,
    plan: WorkspacePlan,
  ): Promise<WorkspacePlan> {
    const { stripeCustomerId, tenantId } = plan;

    if (!stripeCustomerId) {
      return plan;
    }

    const { data: subscriptions } = await this.stripe.ask(
      'plan subscriptions',
      (api) =>
        api.subscriptions.list({
          customer: stripeCustomerId,
          status: 'all',
          limit: 100,
        }),
    );
    const live = subscriptions
      .filter(({ status }) => LIVE[status])
      .sort((a, b) => b.created - a.created);

    if (live.length > 1) {
      // Never canceled alone: a person decides which one is refunded.
      const error = new Error(
        `several subscriptions to RevenueOps tenantId=${tenantId}`,
      );
      this.logger.error(error.message);
      reportError(error, { operation: 'plan sync', tenantId });
    }

    return this.save(tx, plan, live[0]);
  }

  private async save(
    tx: Prisma.TransactionClient,
    plan: WorkspacePlan,
    subscription: Stripe.Subscription | undefined,
  ): Promise<WorkspacePlan> {
    const data = subscription
      ? await this.describe(tx, plan, subscription)
      : plan.stripeSubscriptionId
        ? {
            status: 'ENDED' as const,
            endedAt: new Date(),
            endsAt: null,
            pastDueSince: null,
            stripeSubscriptionId: null,
          }
        : null;

    if (!data) {
      return plan;
    }

    const updated = await tx.workspacePlan.update({
      where: { id: plan.id },
      data,
      include: { offer: true },
    });

    if (updated.status !== plan.status || updated.offerId !== plan.offerId) {
      await tx.auditLog.create({
        data: {
          tenantId: plan.tenantId,
          action: AuditLogAction.WorkspacePlanChanged,
          entityType: AuditLogEntityType.Workspace,
          entityId: plan.tenantId,
          metadata: {
            fromStatus: plan.status,
            toStatus: updated.status,
            offer: updated.offer?.name ?? null,
          },
        },
      });
    }

    return updated;
  }

  private async describe(
    tx: Prisma.TransactionClient,
    plan: WorkspacePlan,
    subscription: Stripe.Subscription,
  ): Promise<Prisma.WorkspacePlanUncheckedUpdateInput> {
    const [item] = subscription.items.data;
    const status = LIVE[subscription.status]!;
    const offer: Offer | null = item
      ? await tx.offer.findUnique({ where: { stripePriceId: item.price.id } })
      : null;

    if (!offer) {
      this.logger.error(
        `no offer for price=${item?.price.id} tenantId=${plan.tenantId}`,
      );
    }

    const periodEnd = toDate(item?.current_period_end);

    return {
      status,
      offerId: offer?.id ?? plan.offerId,
      stripeSubscriptionId: subscription.id,
      checkoutSessionId: null,
      currentPeriodEnd: periodEnd,
      endsAt:
        toDate(subscription.cancel_at) ??
        (subscription.cancel_at_period_end ? periodEnd : null),
      trialEndsAt:
        status === 'TRIALING'
          ? toDate(subscription.trial_end)
          : plan.trialEndsAt,
      pastDueSince:
        status === 'PAST_DUE' ? (plan.pastDueSince ?? new Date()) : null,
      endedAt: null,
    };
  }

  private async createCustomer(
    tx: Prisma.TransactionClient,
    tenantId: number,
    email: string,
  ): Promise<string> {
    const { name, settings } = await tx.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: { name: true, settings: { select: { companyName: true } } },
    });
    const { id } = await this.stripe.ask('plan customer', (api) =>
      api.customers.create({
        email,
        name: settings?.companyName ?? name,
        metadata: { tenantId },
      }),
    );

    return id;
  }

  /** A page already used stays: its subscription is then found by the sync. */
  private async closeCheckout({
    checkoutSessionId,
  }: WorkspacePlan): Promise<void> {
    if (!checkoutSessionId) {
      return;
    }

    const { status } = await this.stripe.ask('plan checkout', (api) =>
      api.checkout.sessions.retrieve(checkoutSessionId),
    );

    if (status === 'open') {
      await this.stripe.ask('plan checkout end', (api) =>
        api.checkout.sessions.expire(checkoutSessionId),
      );
    }
  }

  private withPlan<T>(
    tenantId: number,
    work: (tx: Prisma.TransactionClient, plan: WorkspacePlan) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.workspacePlan.createMany({
        data: { tenantId },
        skipDuplicates: true,
      });
      await tx.$queryRaw`
        SELECT "id" FROM "WorkspacePlan" WHERE "tenantId" = ${tenantId} FOR UPDATE`;

      return work(
        tx,
        await tx.workspacePlan.findUniqueOrThrow({ where: { tenantId } }),
      );
    }, TRANSACTION);
  }
}

function checkoutParams(
  tenantId: number,
  customer: string,
  price: string,
  { locale, trialEndsAt }: { locale: string; trialEndsAt: Date | null },
): Stripe.Checkout.SessionCreateParams {
  const now = Date.now();
  const returnUrl = `${getFrontendUrl()}/settings/plan`;
  // Paying early does not lose the days of the trial that remain.
  const keepsTrial =
    trialEndsAt && trialEndsAt.getTime() - now > SHORTEST_TRIAL_MS;

  return {
    mode: 'subscription',
    customer,
    client_reference_id: String(tenantId),
    line_items: [{ price, quantity: 1 }],
    locale: locale === 'en' ? 'en' : 'fr',
    success_url: `${returnUrl}?checkout=done`,
    cancel_url: returnUrl,
    expires_at: Math.floor(now / 1000) + CHECKOUT_MINUTES * 60,
    billing_address_collection: 'required',
    tax_id_collection: { enabled: true },
    customer_update: { name: 'auto', address: 'auto' },
    subscription_data: {
      metadata: { tenantId },
      ...(keepsTrial && {
        trial_end: Math.floor(trialEndsAt.getTime() / 1000),
      }),
    },
  };
}

function toDate(seconds: number | null | undefined): Date | null {
  return seconds ? new Date(seconds * 1000) : null;
}
