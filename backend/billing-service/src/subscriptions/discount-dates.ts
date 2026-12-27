import { BadRequestException } from '@nestjs/common';
import type { SubscriptionDiscount } from '@prisma/client';
import { periodsStartedBefore } from './billing-period';
import type { DiscountDto } from './dto/subscription-price.dto';
import type { WithTerms } from './subscription-terms';

const FAR_AWAY = new Date(Date.UTC(9999, 0, 1));

type NewDiscount = Pick<
  SubscriptionDiscount,
  'rate' | 'amount' | 'startsAt' | 'endsAt'
>;

/** A discount from a period, which must already have the terms of this period. */
export function discountFrom(
  subscription: Omit<WithTerms, 'changes' | 'discounts'>,
  { rate, amount, periods }: DiscountDto,
  startsAt: Date,
): NewDiscount {
  if ((rate === undefined) === (amount === undefined)) {
    throw new BadRequestException('Send either a rate or an amount');
  }

  return {
    rate: rate ?? null,
    amount: amount ?? null,
    startsAt,
    endsAt: periods
      ? (periodsStartedBefore(
          { ...subscription, currentPeriodEnd: startsAt },
          FAR_AWAY,
          periods,
        ).at(-1)?.periodEnd ?? null)
      : null,
  };
}
