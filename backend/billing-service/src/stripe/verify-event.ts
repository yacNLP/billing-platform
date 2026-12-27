import { BadRequestException, RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import type Stripe from 'stripe';
import { StripeClient } from './stripe-client.service';

/** The event, once its signature is checked on the exact bytes received. */
export function verifyEvent(
  stripe: StripeClient,
  { rawBody }: RawBodyRequest<Request>,
  signature: string,
  from: 'companies' | 'platform',
): Stripe.Event {
  try {
    return stripe.readEvent(rawBody ?? Buffer.alloc(0), signature, from);
  } catch (error: unknown) {
    if (from === 'companies' ? !stripe.isEnabled : !stripe.canSellPlans) {
      throw error;
    }

    throw new BadRequestException('Invalid signature');
  }
}
