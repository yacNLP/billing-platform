import { periodText } from '../invoices/issue-invoice';
import type { BillingPeriod } from '../subscriptions/billing-period';

type Terms = { planId: number; planName: string; quantity: number };

/** What a change bills or credits, in the language of the customer. */
export function changeText(
  before: Terms,
  after: Terms,
  period: BillingPeriod,
  locale: string,
): string {
  const isEnglish = locale === 'en';
  const days = periodText(period, locale);

  if (before.planId === after.planId) {
    const change =
      before.quantity === after.quantity
        ? isEnglish
          ? 'new price'
          : 'nouveau prix'
        : isEnglish
          ? `quantity from ${before.quantity} to ${after.quantity}`
          : `quantité de ${before.quantity} à ${after.quantity}`;

    return `${after.planName}, ${change}, ${days}`;
  }

  const [from, to] = [before, after].map(({ planName, quantity }) =>
    before.quantity === after.quantity ? planName : `${planName} × ${quantity}`,
  );

  return isEnglish
    ? `Change from ${from} to ${to}, ${days}`
    : `Passage de ${from} à ${to}, ${days}`;
}
