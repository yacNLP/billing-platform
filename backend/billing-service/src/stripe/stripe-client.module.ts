import { Module } from '@nestjs/common';
import { OpenCheckoutsService } from './open-checkouts.service';
import { StripeCustomersService } from './stripe-customers.service';
import { StripeClient } from './stripe-client.service';

/** Apart from the online payments, so that every module can use it. */
@Module({
  providers: [StripeClient, OpenCheckoutsService, StripeCustomersService],
  exports: [StripeClient, OpenCheckoutsService, StripeCustomersService],
})
export class StripeClientModule {}
