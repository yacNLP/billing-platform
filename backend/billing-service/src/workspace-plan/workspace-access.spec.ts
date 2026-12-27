import { AccessPlan, getWorkspaceAccess } from './workspace-access';

const now = new Date('2027-03-20T12:00:00Z');
const plan = (values: Partial<AccessPlan>): AccessPlan => ({
  status: 'ACTIVE',
  endedAt: null,
  pastDueSince: null,
  stripeSubscriptionId: null,
  trialEndsAt: null,
  ...values,
});

describe('getWorkspaceAccess', () => {
  it.each([null, plan({ status: 'PILOT' }), plan({ status: 'ACTIVE' })])(
    'lets a pilot and a customer work',
    (value) => {
      expect(getWorkspaceAccess(value, now)).toEqual({
        isReadOnly: false,
        reason: null,
        readOnlyFrom: null,
      });
    },
  );

  it('ends with the trial, to the minute', () => {
    const trial = plan({
      status: 'TRIALING',
      trialEndsAt: new Date('2027-03-20T12:01:00Z'),
    });

    expect(getWorkspaceAccess(trial, now)).toMatchObject({
      isReadOnly: false,
      reason: 'TRIAL_ENDED',
    });
    expect(
      getWorkspaceAccess(trial, new Date('2027-03-20T12:01:00Z')).isReadOnly,
    ).toBe(true);
  });

  it('waits for Stripe at the end of a trial that has a subscription', () => {
    const trial = plan({
      status: 'TRIALING',
      stripeSubscriptionId: 'sub_1',
      trialEndsAt: new Date('2027-03-20T11:00:00Z'),
    });

    expect(getWorkspaceAccess(trial, now).isReadOnly).toBe(false);
  });

  it('leaves 14 days to pay', () => {
    const unpaid = (since: string) =>
      getWorkspaceAccess(
        plan({ status: 'PAST_DUE', pastDueSince: new Date(since) }),
        now,
      );

    expect(unpaid('2027-03-06T12:00:01Z').isReadOnly).toBe(false);
    expect(unpaid('2027-03-06T12:00:00Z')).toMatchObject({
      isReadOnly: true,
      reason: 'UNPAID',
    });
  });

  it('is read-only once the subscription has ended', () => {
    expect(getWorkspaceAccess(plan({ status: 'ENDED' }), now).isReadOnly).toBe(
      true,
    );
  });
});
