import type Stripe from 'stripe';

/** The methods that can be charged again without the customer. */
export function isReusable({ type }: Stripe.PaymentMethod): boolean {
  return type === 'card' || type === 'sepa_debit' || type === 'link';
}

/** What the customer recognizes, such as "visa 4242". */
export function describeMethod(method: Stripe.PaymentMethod): string {
  if (method.card) {
    return `${method.card.brand} ${method.card.last4}`;
  }

  return method.sepa_debit?.last4
    ? `SEPA ${method.sepa_debit.last4}`
    : method.type;
}
