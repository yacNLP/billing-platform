import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import type Stripe from 'stripe';
import { errorMessage } from '../common/error.util';
import { PrismaService } from '../prisma.service';

/**
 * Does each event once. When it fails, Stripe is told, and sends it again for
 * three days.
 */
@Injectable()
export class StripeEventJournal {
  private readonly logger = new Logger(StripeEventJournal.name);

  constructor(private readonly prisma: PrismaService) {}

  async once(event: Stripe.Event, handle: () => Promise<void>): Promise<void> {
    const { id, type } = event;
    // Null for the account of RevenueOps itself.
    const stripeAccountId = event.account ?? null;
    const known = await this.prisma.stripeEvent.upsert({
      where: { id },
      create: { id, stripeAccountId, type },
      update: { attempts: { increment: 1 } },
    });

    if (known.processedAt) {
      return;
    }

    try {
      await handle();
    } catch (error: unknown) {
      // Nest would otherwise answer with the status and the text of Stripe.
      this.logger.error(
        `event ${type} failed id=${id}: ${errorMessage(error)}`,
      );
      throw new InternalServerErrorException('This event is not done');
    }

    await this.prisma.stripeEvent.update({
      where: { id },
      data: { processedAt: new Date() },
    });
    this.logger.log(`event ${type} done id=${id}`);
  }
}
