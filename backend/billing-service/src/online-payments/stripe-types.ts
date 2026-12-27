import type Stripe from 'stripe';

export type PaymentIntentError = Stripe.PaymentIntent['last_payment_error'];

/** Stripe gives either the id of a linked object, or the whole object. */
export function idOf(
  value: string | { id: string } | null | undefined,
): string | null {
  return typeof value === 'string' ? value : (value?.id ?? null);
}

export function expanded<T extends { id: string }>(
  value: string | T | null | undefined,
): T | null {
  return typeof value === 'object' && value !== null ? value : null;
}
