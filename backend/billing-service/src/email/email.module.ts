import { Module } from '@nestjs/common';
import { EmailOutboxService } from './email-outbox.service';
import { EmailRetryService } from './email-retry.service';
import { EmailService } from './email.service';

@Module({
  providers: [EmailService, EmailOutboxService, EmailRetryService],
  exports: [EmailOutboxService],
})
export class EmailModule {}
