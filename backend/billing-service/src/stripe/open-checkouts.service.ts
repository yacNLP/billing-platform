import { Injectable, Logger } from '@nestjs/common';
import { OnlinePaymentStatus, Prisma } from '@prisma/client';
import { errorMessage } from '../common/error.util';
import { PrismaService } from '../prisma.service';
import { StripeClient } from './stripe-client.service';

/**
 * Closes the payment pages that ask for an amount that is not due any more, so
 * that nobody pays twice. A payment made just before is still recorded: the
 * invoice is then paid in excess, and the action center asks to refund it.
 */
@Injectable()
export class OpenCheckoutsService {
  private readonly logger = new Logger(OpenCheckoutsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeClient,
  ) {}

  closeFor(tenantId: number, invoiceId: number): Promise<void> {
    return this.close({ tenantId, invoiceId });
  }

  closeAll(tenantId: number): Promise<void> {
    return this.close({ tenantId });
  }

  /** Never throws: what the caller did is already written. */
  private async close(where: Prisma.OnlinePaymentWhereInput): Promise<void> {
    if (!this.stripe.isEnabled) {
      return;
    }

    const open = await this.prisma.onlinePayment.findMany({
      where: {
        ...where,
        origin: 'PAGE',
        status: OnlinePaymentStatus.OPEN,
        checkoutSessionId: { not: null },
      },
      select: { id: true, checkoutSessionId: true, stripeAccountId: true },
    });

    for (const { id, checkoutSessionId, stripeAccountId } of open) {
      try {
        await this.stripe.api.checkout.sessions.expire(
          checkoutSessionId!,
          {},
          { stripeAccount: stripeAccountId },
        );
        await this.prisma.onlinePayment.updateMany({
          where: { id, status: OnlinePaymentStatus.OPEN },
          data: { status: OnlinePaymentStatus.CANCELED },
        });
      } catch (error: unknown) {
        // Already paid, or it ends by itself within half an hour.
        this.logger.warn(
          `checkout not closed id=${id}: ${errorMessage(error)}`,
        );
      }
    }
  }
}
