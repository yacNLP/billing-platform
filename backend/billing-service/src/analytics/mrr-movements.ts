import type { StateAt } from './subscription-history';

/** A contract: what a customer has for a product, whatever its subscription. */
export type Contract = { customerId: number; before: StateAt; after: StateAt };

/** They add up exactly: start + new + resumed + expansion - the others = end. */
export type MrrMovements = {
  startMrr: number;
  newMrr: number;
  resumedMrr: number;
  expansionMrr: number;
  contractionMrr: number;
  suspendedMrr: number;
  churnedMrr: number;
  endMrr: number;
};

/** Who pays. The same way: start + new + resumed - suspended - lost = end. */
export type CustomerMovements = {
  startCustomers: number;
  newCustomers: number;
  resumedCustomers: number;
  suspendedCustomers: number;
  lostCustomers: number;
  endCustomers: number;
};

type Kind =
  'new' | 'resumed' | 'expansion' | 'contraction' | 'suspended' | 'churned';

export function mrrMovements(contracts: Contract[]): MrrMovements {
  const sums: Record<Kind, number> = {
    new: 0,
    resumed: 0,
    expansion: 0,
    contraction: 0,
    suspended: 0,
    churned: 0,
  };
  let start = 0;

  for (const { before, after } of contracts) {
    start += before.monthlyAmount;
    sums[kindOf(before, after)] += Math.abs(
      after.monthlyAmount - before.monthlyAmount,
    );
  }

  // Each step is the difference between two rounded totals: rounding each one
  // alone could miss the end by a few cents.
  let exact = start;
  const step = (change: number) => {
    const from = Math.round(exact);
    exact += change;
    return Math.abs(Math.round(exact) - from);
  };

  return {
    startMrr: Math.round(start),
    newMrr: step(sums.new),
    resumedMrr: step(sums.resumed),
    expansionMrr: step(sums.expansion),
    contractionMrr: step(-sums.contraction),
    suspendedMrr: step(-sums.suspended),
    churnedMrr: step(-sums.churned),
    endMrr: Math.round(exact),
  };
}

export function customerMovements(contracts: Contract[]): CustomerMovements {
  const customers = new Map<number, { before: StateAt; after: StateAt }>();

  for (const { customerId, before, after } of contracts) {
    const known = customers.get(customerId);
    customers.set(customerId, {
      before: merge(known?.before, before),
      after: merge(known?.after, after),
    });
  }

  const movements = {
    startCustomers: 0,
    newCustomers: 0,
    resumedCustomers: 0,
    suspendedCustomers: 0,
    lostCustomers: 0,
    endCustomers: 0,
  };

  for (const { before, after } of customers.values()) {
    const paid = before.monthlyAmount > 0;
    const pays = after.monthlyAmount > 0;
    movements.startCustomers += paid ? 1 : 0;
    movements.endCustomers += pays ? 1 : 0;

    if (!paid && pays) {
      movements[before.isSuspended ? 'resumedCustomers' : 'newCustomers'] += 1;
    }

    if (paid && !pays) {
      movements[after.isSuspended ? 'suspendedCustomers' : 'lostCustomers'] +=
        1;
    }
  }

  return movements;
}

/** One paid contract is enough to be a customer who pays. */
export function merge(known: StateAt | undefined, state: StateAt): StateAt {
  return {
    isSuspended: state.isSuspended || (known?.isSuspended ?? false),
    monthlyAmount: state.monthlyAmount + (known?.monthlyAmount ?? 0),
  };
}

function kindOf(before: StateAt, after: StateAt): Kind {
  if (before.monthlyAmount === 0) {
    return before.isSuspended ? 'resumed' : 'new';
  }

  if (after.monthlyAmount === 0) {
    return after.isSuspended ? 'suspended' : 'churned';
  }

  return after.monthlyAmount > before.monthlyAmount
    ? 'expansion'
    : 'contraction';
}
