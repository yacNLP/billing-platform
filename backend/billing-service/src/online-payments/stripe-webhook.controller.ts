import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import type Stripe from 'stripe';
import { Public } from '../auth/public.decorator';
import { StripeClient } from '../stripe/stripe-client.service';
import { StripeEventsService } from './stripe-events.service';

@ApiExcludeController()
@Public()
@Controller('stripe')
export class StripeWebhookController {
  constructor(
    private readonly stripe: StripeClient,
    private readonly events: StripeEventsService,
  ) {}

  @HttpCode(200)
  @Post('webhook')
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature = '',
  ): Promise<{ received: true }> {
    await this.events.receive(this.verify(request.rawBody, signature));

    return { received: true };
  }

  private verify(body: Buffer | undefined, signature: string): Stripe.Event {
    try {
      return this.stripe.readEvent(body ?? Buffer.alloc(0), signature);
    } catch (error: unknown) {
      if (!this.stripe.isEnabled) {
        throw error;
      }

      throw new BadRequestException('Invalid signature');
    }
  }
}
