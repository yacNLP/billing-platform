import { Injectable, Logger } from '@nestjs/common';
import { Customer, StripeAccount, StripeCustomer } from '@prisma/client';
import Stripe from 'stripe';
import { lockTenant } from '../common/tenant/lock-tenant';
import { processEach } from '../common/process-each';
import { PrismaService } from '../prisma.service';
import { StripeClient } from './stripe-client.service';

/** The customers of a company, as its Stripe account knows them. */
@Injectable()
export class StripeCustomersService {
  private readonly logger = new Logger(StripeCustomersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeClient,
  ) {}

  async getOrCreate(
    { stripeAccountId }: StripeAccount,
    { email, id: customerId, name, tenantId }: Customer,
  ): Promise<StripeCustomer> {
    const where = { customerId, tenantId, stripeAccountId };
    const existing = await this.prisma.stripeCustomer.findFirst({ where });

    if (existing) {
      return existing;
    }

    const remote = await this.stripe.ask('customer creation', (api) =>
      api.customers.create({ name, email }, { stripeAccount: stripeAccountId }),
    );

    return this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      // Another request was faster.
      const created = await tx.stripeCustomer.findFirst({ where });

      if (created) {
        return created;
      }

      // The one of a previous Stripe account cannot be charged any more.
      await tx.stripeCustomer.deleteMany({ where: { customerId, tenantId } });
      return tx.stripeCustomer.create({
        data: { ...where, stripeCustomerId: remote.id },
      });
    });
  }

  /**
   * Deletes the anonymized customers at Stripe, with their payment methods. The
   * link is kept until it is done, so that a job finishes what failed.
   */
  async eraseAnonymized(tenantId: number) {
    const customers = this.stripe.isEnabled
      ? await this.prisma.stripeCustomer.findMany({
          where: { tenantId, customer: { anonymizedAt: { not: null } } },
        })
      : [];
    const result = await processEach(
      customers,
      'customer erasure',
      this.logger,
      async ({ id, stripeAccountId, stripeCustomerId }) => {
        try {
          await this.stripe.api.customers.del(
            stripeCustomerId,
            {},
            { stripeAccount: stripeAccountId },
          );
        } catch (error: unknown) {
          if (!isMissing(error)) {
            throw error;
          }
        }

        await this.prisma.stripeCustomer.delete({ where: { id, tenantId } });
        return true;
      },
    );

    return { scanned: customers.length, ...result };
  }
}

function isMissing(error: unknown): boolean {
  return (
    error instanceof Stripe.errors.StripeError &&
    error.code === 'resource_missing'
  );
}
