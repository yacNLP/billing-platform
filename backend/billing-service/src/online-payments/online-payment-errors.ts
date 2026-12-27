import { PaymentIntentError } from './stripe-types';

/**
 * Refusals that the same payment method gives again, whatever the day: the
 * customer has to act.
 */
const FINAL_CODES = new Set([
  'account_closed',
  'authentication_required',
  'authorization_revoked',
  'bank_account_restricted',
  'debit_disputed',
  'debit_not_authorized',
  'do_not_honor',
  'expired_card',
  'fraudulent',
  'incorrect_number',
  'invalid_account',
  'lost_card',
  'pickup_card',
  'recipient_deceased',
  'restricted_card',
  'revocation_of_all_authorizations',
  'revocation_of_authorization',
  'stolen_card',
  'transaction_not_allowed',
]);

/** The most precise code that Stripe gives. */
export function failureCodeOf(error: PaymentIntentError): string {
  return error?.decline_code ?? error?.code ?? 'unknown';
}

export function canRetry(failureCode: string | null): boolean {
  return failureCode !== null && !FINAL_CODES.has(failureCode);
}
