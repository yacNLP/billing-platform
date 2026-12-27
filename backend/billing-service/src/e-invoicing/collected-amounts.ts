import type { Payment, Refund } from '@prisma/client';
import type { InvoiceTotals } from '../invoices/invoice-tax';
import type { CollectedAmount } from './lifecycle';

export type Movement = {
  /** Unique for an invoice, so that it is told once. */
  key: string;
  /** Negative when the money was given back. */
  amount: number;
  at: Date;
};

type PaidInvoice = {
  payments: Pick<
    Payment,
    'id' | 'status' | 'amount' | 'paidAt' | 'canceledAt'
  >[];
  refunds: Pick<
    Refund,
    'id' | 'amount' | 'refundedAt' | 'canceledAt' | 'onlineStatus'
  >[];
};

/**
 * The money of an invoice that the platform does not know yet. What was
 * canceled before being told is not told at all.
 */
export function untoldMovements(
  { payments, refunds }: PaidInvoice,
  told: ReadonlySet<string>,
): Movement[] {
  return allMovements({ payments, refunds }).filter(
    ({ key, cancels, canceledBy }) =>
      !told.has(key) &&
      (cancels === undefined || told.has(cancels)) &&
      canceledBy === undefined,
  );
}

/** What was already told, to split the next amount without a drift. */
export function toldAmount(
  invoice: PaidInvoice,
  told: ReadonlySet<string>,
): number {
  return allMovements(invoice)
    .filter(({ key }) => told.has(key))
    .reduce((sum, { amount }) => sum + amount, 0);
}

function allMovements({
  payments,
  refunds,
}: PaidInvoice): (Movement & { cancels?: string; canceledBy?: string })[] {
  const received = payments
    .filter(({ status, paidAt }) => status === 'SUCCESS' && paidAt)
    .flatMap(({ id, amount, paidAt, canceledAt }) =>
      withCancelation(`payment:${id}`, amount, paidAt!, canceledAt),
    );
  const givenBack = refunds
    // One made online counts once Stripe did it.
    .filter(
      ({ onlineStatus }) =>
        onlineStatus === null || onlineStatus === 'SUCCEEDED',
    )
    .flatMap(({ id, amount, refundedAt, canceledAt }) =>
      withCancelation(`refund:${id}`, -amount, refundedAt, canceledAt),
    );

  return [...received, ...givenBack].sort(
    (a, b) => a.at.getTime() - b.at.getTime(),
  );
}

function withCancelation(
  key: string,
  amount: number,
  at: Date,
  canceledAt: Date | null,
) {
  if (!canceledAt) {
    return [{ key, amount, at }];
  }

  const cancelKey = `${key}:canceled`;

  return [
    { key, amount, at, canceledBy: cancelKey },
    { key: cancelKey, amount: -amount, at: canceledAt, cancels: key },
  ];
}

/**
 * Splits money between the VAT rates of the invoice, in proportion of their
 * totals. Knowing what was split before, the parts always add up exactly.
 */
export function splitByRate(
  { groups }: Pick<InvoiceTotals, 'groups'>,
  before: number,
  amount: number,
): CollectedAmount[] {
  const already = share(groups, before);
  const after = share(groups, before + amount);

  return groups
    .map(({ vatRate }, index) => ({
      vatRate,
      amount: after[index] - already[index],
    }))
    .filter((part) => part.amount !== 0);
}

function share(groups: InvoiceTotals['groups'], amount: number): number[] {
  const total = groups.reduce(
    (sum, group) => sum + group.amount + group.tax,
    0,
  );
  let gross = 0;
  let shared = 0;

  return groups.map((group) => {
    gross += group.amount + group.tax;
    // Larger than what a number holds exactly.
    const cumulated = Number((BigInt(amount) * BigInt(gross)) / BigInt(total));
    const part = cumulated - shared;
    shared = cumulated;

    return part;
  });
}
