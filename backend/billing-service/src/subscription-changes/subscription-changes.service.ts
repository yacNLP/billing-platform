import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BillingInterval,
  Invoice,
  InvoiceStatus,
  Prisma,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { assertConfirmed, confirmationOf } from '../common/confirmation';
import { PLAN_SUMMARY } from '../common/linked-entities';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import {
  type Credit,
  CreditNotesService,
} from '../invoices/credit-notes.service';
import { lockInvoice, remainingAmount } from '../invoices/invoice-settlement';
import { issueInvoice } from '../invoices/issue-invoice';
import { PrismaService } from '../prisma.service';
import { OpenCheckoutsService } from '../stripe/open-checkouts.service';
import {
  addDays,
  type BillingPeriod,
  firstPeriod,
  periodsStartedBefore,
} from '../subscriptions/billing-period';
import { changeEntry } from '../subscriptions/change-entry';
import { getInvoiceTotals } from '../subscriptions/invoice-total';
import { prorate, proratedPart } from '../subscriptions/proration';
import { SubscriptionBillingService } from '../subscriptions/subscription-billing.service';
import { SubscriptionRecoveryService } from '../subscriptions/subscription-recovery.service';
import {
  assertBillable,
  type ChangedTerms,
  type PeriodPrice,
  priceOf,
  termsOf,
} from '../subscriptions/subscription-terms';
import { hasStarted, isTrialPeriod } from '../subscriptions/subscription-trial';
import { getPaymentTermsDays } from '../tenant-settings/payment-terms';
import { changeText } from './change-text';
import {
  assertRenews,
  type ChangeableSubscription,
  findChangeable,
} from './changeable-subscription';
import {
  ConfirmChangeDto,
  PreviewChangeDto,
} from './dto/change-subscription.dto';

type Terms = PeriodPrice & {
  planId: number;
  planName: string;
  interval: BillingInterval;
  intervalCount: number;
};

export type ChangePreview = {
  subscriptionId: number;
  when: PreviewChangeDto['when'];
  currency: string;
  /** Both for the same period, without VAT. */
  before: Terms;
  after: Terms;
  /** Null for a change at the next period. */
  proration: {
    effectiveAt: Date;
    remainingDays: number;
    totalDays: number;
    /** Billed when positive, credited when negative, without VAT. */
    amount: number;
  } | null;
  /** Issued at once for what is added. */
  invoice: {
    amountExclTax: number | null;
    amountTax: number | null;
    amount: number;
    paymentTermsDays: number;
  } | null;
  /** Issued at once for what is taken off, VAT included. */
  creditNotes: {
    invoiceId: number;
    invoiceNumber: string;
    amount: number;
    /** Already paid: to be given back to the customer. */
    toRefund: number;
  }[];
  /** What the invoices do not have any more to be credited, without VAT. */
  notCredited: number;
  /** Why the current period is not touched, when it is not. */
  nothingBilled: 'TRIAL' | 'NOT_STARTED' | 'NO_INVOICE' | null;
  /** Null when the subscription will not renew. VAT included. */
  nextPeriod: { startsAt: Date; amount: number } | null;
  /** The change that was waiting, and that this one replaces. */
  replacedChangeId: number | null;
  confirmation: string;
};

type Supplement = { amount: number; period: BillingPeriod };
type CreditedInvoice = { invoice: Invoice; credit: Credit };

type Computed = {
  preview: ChangePreview;
  subscription: ChangeableSubscription;
  terms: ChangedTerms;
  supplement: Supplement | null;
  credits: CreditedInvoice[];
  /** What a document says of the change. */
  text: string;
};

/**
 * Changes the plan, the price or the quantity of a subscription. At once, the
 * days that are left are billed by a new invoice or taken off by a credit note.
 * At the next period, nothing is issued before its own invoice.
 */
@Injectable()
export class SubscriptionChangesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly subscriptionBilling: SubscriptionBillingService,
    private readonly subscriptionRecovery: SubscriptionRecoveryService,
    private readonly creditNotes: CreditNotesService,
    private readonly openCheckouts: OpenCheckoutsService,
  ) {}

  /** The changes of a subscription with what they issued, newest first. */
  async findAll(subscriptionId: number) {
    const tenantId = this.tenantContext.getTenantId();
    const found = await this.prisma.subscription.count({
      where: { id: subscriptionId, tenantId },
    });

    if (found === 0) {
      throw new NotFoundException(
        `Subscription with id=${subscriptionId} not found`,
      );
    }

    return this.prisma.subscriptionChange.findMany({
      where: { tenantId, subscriptionId },
      orderBy: { id: 'desc' },
      take: 100,
      include: {
        fromPlan: PLAN_SUMMARY,
        plan: PLAN_SUMMARY,
        invoices: {
          select: { id: true, invoiceNumber: true, amountDue: true },
          orderBy: { id: 'asc' },
        },
        creditNotes: {
          select: {
            id: true,
            invoiceId: true,
            creditNoteNumber: true,
            amount: true,
          },
          orderBy: { id: 'asc' },
        },
      },
    });
  }

  async preview(id: number, dto: PreviewChangeDto): Promise<ChangePreview> {
    return this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, this.tenantContext.getTenantId());
      return (await this.compute(tx, id, dto)).preview;
    });
  }

  async change(id: number, dto: ConfirmChangeDto): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    const creditedIds = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const computed = await this.compute(tx, id, dto);
      assertConfirmed(computed.preview.confirmation, dto.confirmation);
      await this.apply(tx, computed);

      return computed.credits.map(({ invoice }) => invoice.id);
    });

    for (const invoiceId of creditedIds) {
      await this.openCheckouts.closeFor(tenantId, invoiceId);
    }

    if (creditedIds.length > 0) {
      await this.subscriptionRecovery.recoverIfSettled(id);
    }
  }

  async cancelWaiting(id: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const [change] = await tx.subscriptionChange.updateManyAndReturn({
        where: {
          tenantId,
          subscriptionId: id,
          appliedAt: null,
          canceledAt: null,
        },
        data: { canceledAt: new Date() },
      });

      if (!change) {
        throw new NotFoundException(
          'No change is waiting on this subscription',
        );
      }

      await this.auditLogs.recordIn(tx, [
        changeEntry(AuditLogAction.SubscriptionChangeCanceled, change),
      ]);
    });
  }

  private async compute(
    tx: Prisma.TransactionClient,
    id: number,
    dto: PreviewChangeDto,
  ): Promise<Computed> {
    const tenantId = this.tenantContext.getTenantId();
    const now = new Date();
    const subscription = await findChangeable(tx, tenantId, id);
    const { terms, planName } = await this.findTerms(tx, subscription, dto);
    const changed = { ...subscription, ...termsOf(terms), changes: [] };

    if (dto.when === 'NEXT_PERIOD') {
      assertRenews(subscription);
    }

    const current = this.currentCoverage(subscription, now);
    const base =
      dto.when === 'NOW' && !current
        ? await this.findBase(tx, subscription, now)
        : null;

    if (dto.when === 'NOW' && !current) {
      this.assertSameInterval(subscription, terms);
    }

    const pricedAt = base?.periodStart ?? subscription.currentPeriodStart;
    // A trial is free: what is compared is the period that follows it.
    const comparedAt =
      dto.when === 'NEXT_PERIOD' || isTrialPeriod(subscription)
        ? subscription.currentPeriodEnd
        : pricedAt;
    const before = priceOf(subscription, comparedAt);
    const after = priceOf(changed, comparedAt);
    const next = priceOf(changed, subscription.currentPeriodEnd);
    [after, next].forEach(assertBillable);

    const proration = base && prorate(base, now);
    const difference = proration
      ? proratedPart(after.amount - before.amount, proration)
      : 0;
    const period = base &&
      proration && {
        periodStart: proration.effectiveAt,
        periodEnd: base.periodEnd,
      };
    const credits =
      base && difference < 0
        ? await this.findCredits(tx, subscription.id, base, -difference)
        : [];
    const credited = credits
      .flatMap(({ credit }) => credit.lines)
      .reduce((sum, line) => sum + line.amount, 0);
    const getTotals = await getInvoiceTotals(tx, tenantId, [subscription]);
    const supplement =
      period && difference > 0 ? { amount: difference, period } : null;
    const consequences = {
      subscriptionId: id,
      when: dto.when,
      currency: subscription.currencySnapshot,
      before: describe(subscription, subscription.plan.name, before),
      after: describe(changed, planName, after),
      proration: proration && { ...proration, amount: difference },
      invoice: supplement && {
        ...withoutGroups(getTotals(subscription, supplement.amount)),
        paymentTermsDays: await getPaymentTermsDays(tx, tenantId),
      },
      creditNotes: credits.map(({ invoice, credit }) => ({
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        amount: credit.totals.amount,
        toRefund: Math.max(
          0,
          credit.totals.amount - Math.max(0, remainingAmount(invoice)),
        ),
      })),
      notCredited: Math.max(0, -difference - credited),
      nothingBilled:
        dto.when === 'NOW' && !base
          ? (current ?? ('NO_INVOICE' as const))
          : null,
      nextPeriod: subscription.cancelAtPeriodEnd
        ? null
        : {
            startsAt: subscription.currentPeriodEnd,
            amount: getTotals(subscription, next.amount).amount,
          },
      replacedChangeId: subscription.changes[0]?.id ?? null,
    };

    return {
      preview: { ...consequences, confirmation: confirmationOf(consequences) },
      subscription,
      terms,
      supplement,
      credits,
      text: period
        ? changeText(
            { ...subscription, planName: subscription.plan.name },
            { ...terms, planName },
            period,
            subscription.customer.locale,
          )
        : '',
    };
  }

  private async apply(
    tx: Prisma.TransactionClient,
    { preview, subscription, terms, supplement, credits, text }: Computed,
  ): Promise<void> {
    const { id, tenantId } = subscription;
    const now = new Date();
    const isNow = preview.when === 'NOW';

    if (preview.replacedChangeId) {
      await tx.subscriptionChange.update({
        where: { id: preview.replacedChangeId, tenantId },
        data: { canceledAt: now },
      });
    }

    const change = await tx.subscriptionChange.create({
      data: {
        tenantId,
        subscriptionId: id,
        fromPlanId: subscription.planId,
        fromQuantity: subscription.quantity,
        fromAmount: subscription.amountSnapshot,
        fromInterval: subscription.intervalSnapshot,
        fromIntervalCount: subscription.intervalCountSnapshot,
        ...terms,
        ...(isNow
          ? {
              appliedAt: now,
              effectiveAt: preview.proration?.effectiveAt ?? now,
            }
          : {}),
        createdByUserId: this.tenantContext.getActorUserId(),
      },
    });

    if (!isNow) {
      await this.auditLogs.recordIn(tx, [
        changeEntry(AuditLogAction.SubscriptionChangeScheduled, change, {
          startsAt: subscription.currentPeriodEnd.toISOString(),
        }),
      ]);
      return;
    }

    await tx.subscription.update({
      where: { id, tenantId },
      data: {
        ...termsOf(terms),
        // Its first period was planned with the previous interval.
        ...(preview.nothingBilled === 'NOT_STARTED' &&
        !isTrialPeriod(subscription)
          ? {
              currentPeriodEnd: firstPeriod(
                { ...subscription, ...termsOf(terms) },
                subscription.startDate,
              ).periodEnd,
            }
          : {}),
      },
    });

    const invoice =
      supplement &&
      (await issueInvoice(tx, {
        tenantId,
        customerId: subscription.customerId,
        subscriptionId: id,
        subscriptionChangeId: change.id,
        currency: subscription.currencySnapshot,
        ...supplement.period,
        issuedAt: now,
        dueAt: addDays(now, preview.invoice?.paymentTermsDays ?? 0),
        lines: [
          { description: text, quantity: 1, unitAmount: supplement.amount },
        ],
      }));
    const creditNoteIds: number[] = [];

    for (const { invoice: credited, credit } of credits) {
      const creditNote = await this.creditNotes.issue(
        tx,
        credited,
        credit,
        text,
        change.id,
      );
      creditNoteIds.push(creditNote.id);
    }

    await this.auditLogs.recordIn(tx, [
      changeEntry(AuditLogAction.SubscriptionChanged, change, {
        effectiveAt: change.effectiveAt?.toISOString() ?? null,
        invoiceId: invoice?.id ?? null,
        creditNoteIds,
      }),
    ]);
  }

  /** The price is the one of today when a plan is given, else the agreed one. */
  private async findTerms(
    tx: Prisma.TransactionClient,
    subscription: ChangeableSubscription,
    dto: PreviewChangeDto,
  ): Promise<{ terms: ChangedTerms; planName: string }> {
    const plan =
      dto.planId === undefined
        ? null
        : await tx.plan.findFirst({
            where: {
              id: dto.planId,
              tenantId: subscription.tenantId,
              active: true,
              deletedAt: null,
            },
          });

    if (dto.planId !== undefined && !plan) {
      throw new BadRequestException('Invalid or inactive planId');
    }

    if (plan && plan.productId !== subscription.productId) {
      throw new BadRequestException(
        'The new plan must belong to the same product',
      );
    }

    if (plan && plan.currency !== subscription.currencySnapshot) {
      throw new BadRequestException(
        `The invoices of this subscription are in ${subscription.currencySnapshot}`,
      );
    }

    const terms = {
      planId: plan?.id ?? subscription.planId,
      quantity: dto.quantity ?? subscription.quantity,
      amount: plan?.amount ?? subscription.amountSnapshot,
      interval: plan?.interval ?? subscription.intervalSnapshot,
      intervalCount: plan?.intervalCount ?? subscription.intervalCountSnapshot,
    };
    const isSame = Object.entries(termsOf(terms)).every(
      ([key, value]) =>
        subscription[key as keyof typeof subscription] === value,
    );

    if (isSame) {
      throw new ConflictException(
        'The subscription already has this plan, this price and this quantity',
      );
    }

    return { terms, planName: plan?.name ?? subscription.plan.name };
  }

  /** Why nothing is billed for the current period, when it is not a paid one. */
  private currentCoverage(
    subscription: ChangeableSubscription,
    now: Date,
  ): 'TRIAL' | 'NOT_STARTED' | null {
    if (!hasStarted(subscription, now)) {
      return 'NOT_STARTED';
    }

    return isTrialPeriod(subscription) ? 'TRIAL' : null;
  }

  private assertSameInterval(
    subscription: ChangeableSubscription,
    { interval, intervalCount }: ChangedTerms,
  ): void {
    if (
      interval !== subscription.intervalSnapshot ||
      intervalCount !== subscription.intervalCountSnapshot
    ) {
      throw new BadRequestException(
        'A plan with another billing interval can only start at the next period',
      );
    }
  }

  /**
   * The invoice that covers today, whose days that are left are billed or
   * credited. Null when it was voided or credited in full: nothing is owed for
   * the period, so nothing is added to it.
   */
  private async findBase(
    tx: Prisma.TransactionClient,
    subscription: ChangeableSubscription,
    now: Date,
  ): Promise<Invoice | null> {
    const { id, tenantId, currentPeriodStart, currentPeriodEnd } = subscription;
    const unbilled = await this.subscriptionBilling.withoutBilled(
      tx,
      subscription,
      [{ periodStart: currentPeriodStart, periodEnd: currentPeriodEnd }],
    );

    if (unbilled.length > 0) {
      throw new ConflictException(
        'The current period is not billed: generate the due invoices first',
      );
    }

    const base = await tx.invoice.findFirst({
      where: {
        ...this.inForce(tenantId, id),
        subscriptionChangeId: null,
        periodStart: { lte: now },
        periodEnd: { gt: now },
      },
      orderBy: { id: 'desc' },
    });

    if (!base) {
      return null;
    }

    const [usual] = periodsStartedBefore(
      { ...subscription, currentPeriodEnd: base.periodStart },
      base.periodEnd,
      1,
    );

    // Its amount says nothing about the price of a period.
    if (usual.periodEnd.getTime() !== base.periodEnd.getTime()) {
      throw new ConflictException(
        `Invoice ${base.invoiceNumber} covers an unusual period: choose the next period, or correct it by hand`,
      );
    }

    return base;
  }

  /** Takes an amount off the invoices of the period, the latest first. */
  private async findCredits(
    tx: Prisma.TransactionClient,
    subscriptionId: number,
    base: Invoice,
    amount: number,
  ): Promise<CreditedInvoice[]> {
    const invoices = await tx.invoice.findMany({
      where: {
        ...this.inForce(base.tenantId, subscriptionId),
        OR: [
          { id: base.id },
          {
            subscriptionChangeId: { not: null },
            periodEnd: base.periodEnd,
            periodStart: { gte: base.periodStart },
          },
        ],
      },
      orderBy: { id: 'desc' },
      select: { id: true },
    });
    const credits: CreditedInvoice[] = [];
    let rest = amount;

    for (const { id } of invoices) {
      if (rest === 0) {
        break;
      }

      const invoice = await lockInvoice(tx, base.tenantId, id);
      const credit = await this.creditNotes.computePart(tx, invoice, rest);

      if (credit) {
        credits.push({ invoice, credit });
        rest -= credit.lines.reduce((sum, line) => sum + line.amount, 0);
      }
    }

    return credits;
  }

  private inForce(tenantId: number, subscriptionId: number) {
    return {
      tenantId,
      subscriptionId,
      status: { not: InvoiceStatus.VOID },
      amountCredited: { lt: this.prisma.invoice.fields.amountDue },
    } satisfies Prisma.InvoiceWhereInput;
  }
}

function describe(
  {
    planId,
    intervalSnapshot,
    intervalCountSnapshot,
  }: Pick<
    ChangeableSubscription,
    'planId' | 'intervalSnapshot' | 'intervalCountSnapshot'
  >,
  planName: string,
  price: PeriodPrice,
): Terms {
  return {
    planId,
    planName,
    interval: intervalSnapshot,
    intervalCount: intervalCountSnapshot,
    ...price,
  };
}

function withoutGroups({
  amountExclTax,
  amountTax,
  amount,
}: Pick<
  NonNullable<ChangePreview['invoice']>,
  'amountExclTax' | 'amountTax' | 'amount'
>) {
  return { amountExclTax, amountTax, amount };
}
