import { Controller, Get, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthThrottle } from '../auth/auth-throttle.decorator';
import { Public } from '../auth/public.decorator';
import { StripeClient } from '../stripe/stripe-client.service';
import { StripeEventJournal } from '../stripe/stripe-event-journal.service';
import { verifyEvent } from '../stripe/verify-event';
import { OffersService, PublicOffer } from './offers.service';
import { PlatformBillingService } from './platform-billing.service';

@ApiTags('offers')
@Public()
@Controller()
export class PublicOffersController {
  constructor(
    private readonly offers: OffersService,
    private readonly billing: PlatformBillingService,
    private readonly stripe: StripeClient,
    private readonly journal: StripeEventJournal,
  ) {}

  @AuthThrottle('OFFERS')
  @Get('public/offers')
  findOffers(): Promise<PublicOffer[]> {
    return this.offers.findPublic();
  }

  /** The events of the account of RevenueOps, not of the companies. */
  @ApiExcludeEndpoint()
  @HttpCode(200)
  @Post('stripe/platform-webhook')
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature = '',
  ): Promise<{ received: true }> {
    const event = verifyEvent(this.stripe, request, signature, 'platform');
    await this.journal.once(event, () => this.billing.handle(event));

    return { received: true };
  }
}
