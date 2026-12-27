export class StripeAccountResponseDto {
  /** False when this server has no Stripe key. */
  isAvailable!: boolean;
  isTestMode!: boolean;
  isConnected!: boolean;
  stripeAccountId!: string | null;
  detailsSubmitted!: boolean;
  /** Whether the customers can pay. */
  chargesEnabled!: boolean;
  payoutsEnabled!: boolean;
}
