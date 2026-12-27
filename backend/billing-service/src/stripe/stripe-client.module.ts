import { Module } from '@nestjs/common';
import { OpenCheckoutsService } from './open-checkouts.service';
import { StripeCustomersService } from './stripe-customers.service';
import { StripeEventJournal } from './stripe-event-journal.service';
import { StripeClient } from './stripe-client.service';

/** Apart from the online payments, so that every module can use it. */
@Module({
  providers: [
    StripeClient,
    StripeEventJournal,
    OpenCheckoutsService,
    StripeCustomersService,
  ],
  exports: [
    StripeClient,
    StripeEventJournal,
    OpenCheckoutsService,
    StripeCustomersService,
  ],
})
export class StripeClientModule {}
