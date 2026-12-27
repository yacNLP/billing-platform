import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import Stripe from 'stripe';
import { getStripeConfig, StripeConfig } from '../config/env';

const TIMEOUT_MS = 15_000;

/**
 * The connection to Stripe. Two uses that never mix:
 *
 * - the calls with `stripeAccount` are made on the account of a company, which
 *   gets the money of its customers
 * - those of the workspace plans are made on the account of RevenueOps, which
 *   sells itself to the companies
 */
@Injectable()
export class StripeClient {
  private readonly logger = new Logger(StripeClient.name);
  private readonly config: StripeConfig | null = getStripeConfig();
  private readonly stripe = this.config ? connect(this.config) : null;

  get isEnabled(): boolean {
    return this.stripe !== null;
  }

  get isLive(): boolean {
    return this.config?.isLive ?? false;
  }

  get api(): Stripe {
    if (!this.stripe) {
      throw new NotFoundException('Online payments are not available');
    }

    return this.stripe;
  }

  /** True when RevenueOps can sell itself with Stripe Billing. */
  get canSellPlans(): boolean {
    return Boolean(this.config?.platformWebhookSecret);
  }

  /**
   * Throws when the event was not signed by Stripe. The events of the accounts
   * of the companies, and those of RevenueOps, have two different secrets.
   */
  readEvent(
    payload: Buffer,
    signature: string,
    from: 'companies' | 'platform' = 'companies',
  ): Stripe.Event {
    const secret =
      from === 'companies'
        ? this.config?.webhookSecret
        : this.config?.platformWebhookSecret;

    if (!secret) {
      throw new NotFoundException('Online payments are not available');
    }

    return this.api.webhooks.constructEvent(payload, signature, secret);
  }

  /** For a request that a person waits for: they get a clear answer. */
  async ask<T>(operation: string, call: (api: Stripe) => Promise<T>) {
    try {
      return await call(this.api);
    } catch (error: unknown) {
      if (!(error instanceof Stripe.errors.StripeError)) {
        throw error;
      }

      this.logger.warn(`${operation} failed: ${describeStripeError(error)}`);

      if (isRefusal(error)) {
        throw new ConflictException('Stripe refused this operation');
      }

      throw new BadGatewayException('Stripe does not answer. Try again later.');
    }
  }
}

function connect({ apiUrl, secretKey }: StripeConfig): Stripe {
  return new Stripe(secretKey, {
    // A retry sends the same idempotency key.
    maxNetworkRetries: 2,
    timeout: TIMEOUT_MS,
    telemetry: false,
    ...(apiUrl && {
      host: apiUrl.hostname,
      port: apiUrl.port,
      protocol: apiUrl.protocol === 'http:' ? 'http' : 'https',
    }),
  });
}

/** Stripe answered no: nothing was done, and asking again changes nothing. */
export function isRefusal(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeInvalidRequestError ||
    error instanceof Stripe.errors.StripeCardError ||
    error instanceof Stripe.errors.StripePermissionError
  );
}

/** Without the message, which can quote personal data. */
export function describeStripeError(error: Stripe.errors.StripeError): string {
  return `${error.type} code=${error.code ?? '-'} request=${error.requestId ?? '-'}`;
}
