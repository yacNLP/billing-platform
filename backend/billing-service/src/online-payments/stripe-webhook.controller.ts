import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../auth/public.decorator';
import { StripeClient } from '../stripe/stripe-client.service';
import { verifyEvent } from '../stripe/verify-event';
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
    await this.events.receive(
      verifyEvent(this.stripe, request, signature, 'companies'),
    );

    return { received: true };
  }
}
