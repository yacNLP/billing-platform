import type { StateAt, SubscriptionHistory } from './subscription-history';
import { hasKnownDates, stateAt } from './subscription-history';
import { customerMovements, mrrMovements } from './mrr-movements';

const paying = (monthlyAmount: number): StateAt => ({
  isSuspended: false,
  monthlyAmount,
});
const NONE = paying(0);
const SUSPENDED: StateAt = { isSuspended: true, monthlyAmount: 0 };
const date = (day: string) => new Date(`${day}T00:00:00.000Z`);

const subscription = (
  overrides: Partial<SubscriptionHistory> = {},
): SubscriptionHistory => ({
  customerId: 1,
  productId: 1,
  status: 'ACTIVE',
  isReplaced: false,
  startDate: date('2027-01-10'),
  trialEnd: null,
  endedAt: null,
  amountSnapshot: 3000,
  quantity: 2,
  intervalSnapshot: 'MONTH',
  intervalCountSnapshot: 1,
  discounts: [],
  changes: [],
  suspensions: [],
  ...overrides,
});
const amountAt = (history: SubscriptionHistory, day: string) =>
  stateAt(history, date(day)).monthlyAmount;

describe('MRR movements', () => {
  it('explains the whole difference, to the cent', () => {
    const contracts = [
      [NONE, paying(1000.4)],
      [paying(333.4), paying(666.4)],
      [paying(500.4), paying(100.2)],
      [paying(700.4), NONE],
      [paying(250.4), SUSPENDED],
      [SUSPENDED, paying(90.4)],
    ].map(([before, after], customerId) => ({ customerId, before, after }));
    const moved = mrrMovements(contracts);

    expect(moved).toMatchObject({ startMrr: 1785, endMrr: 1857 });
    expect(
      moved.startMrr +
        moved.newMrr +
        moved.resumedMrr +
        moved.expansionMrr -
        moved.contractionMrr -
        moved.suspendedMrr -
        moved.churnedMrr,
    ).toBe(moved.endMrr);
    expect(Math.abs(moved.churnedMrr - 700)).toBeLessThanOrEqual(1);
  });

  it('loses a customer with the last contract only', () => {
    expect(
      customerMovements([
        { customerId: 1, before: paying(10), after: NONE },
        { customerId: 1, before: paying(10), after: paying(5) },
        { customerId: 2, before: paying(10), after: NONE },
        { customerId: 3, before: paying(10), after: SUSPENDED },
        { customerId: 4, before: SUSPENDED, after: paying(10) },
        { customerId: 5, before: NONE, after: paying(10) },
      ]),
    ).toEqual({
      startCustomers: 3,
      newCustomers: 1,
      resumedCustomers: 1,
      suspendedCustomers: 1,
      lostCustomers: 1,
      endCustomers: 3,
    });
  });
});

describe('Subscription at a date', () => {
  it('starts after the trial and stops at the end', () => {
    const ended = subscription({
      trialEnd: date('2027-02-01'),
      endedAt: date('2027-04-01'),
      status: 'CANCELED',
    });

    expect(amountAt(ended, '2027-01-20')).toBe(0);
    expect(amountAt(ended, '2027-02-01')).toBe(6000);
    expect(amountAt(ended, '2027-03-31')).toBe(6000);
    expect(amountAt(ended, '2027-04-01')).toBe(0);
  });

  it('undoes the changes made since', () => {
    const changed = subscription({
      changes: [
        {
          effectiveAt: date('2027-06-01'),
          fromQuantity: 1,
          fromAmount: 3000,
          fromInterval: 'MONTH',
          fromIntervalCount: 1,
        },
        {
          effectiveAt: date('2027-03-01'),
          fromQuantity: 1,
          fromAmount: 12_000,
          fromInterval: 'YEAR',
          fromIntervalCount: 1,
        },
      ],
    });

    expect(amountAt(changed, '2027-02-01')).toBe(1000);
    expect(amountAt(changed, '2027-03-01')).toBe(3000);
    expect(amountAt(changed, '2027-06-01')).toBe(6000);
  });

  it('counts a discount and a suspension while they last', () => {
    const history = subscription({
      discounts: [
        {
          rate: 1000,
          amount: null,
          startsAt: date('2027-02-10'),
          endsAt: date('2027-03-10'),
        },
      ],
      suspensions: [
        { suspendedAt: date('2027-04-01'), endedAt: date('2027-05-01') },
      ],
    });

    expect(amountAt(history, '2027-02-09')).toBe(6000);
    expect(amountAt(history, '2027-02-10')).toBe(5400);
    expect(amountAt(history, '2027-03-10')).toBe(6000);
    expect(stateAt(history, date('2027-04-15'))).toEqual(SUSPENDED);
    expect(amountAt(history, '2027-05-01')).toBe(6000);
  });

  it('leaves out what has no known date', () => {
    expect(hasKnownDates(subscription({ status: 'CANCELED' }))).toBe(false);
    expect(hasKnownDates(subscription({ isReplaced: true }))).toBe(false);
    expect(
      hasKnownDates(
        subscription({ isReplaced: true, endedAt: date('2027-02-01') }),
      ),
    ).toBe(true);
  });
});
