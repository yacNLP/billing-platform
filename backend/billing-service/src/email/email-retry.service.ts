import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { errorMessage } from '../common/error.util';
import { getEmailMode } from '../config/env';
import { reportError } from '../monitoring/error-reporting';
import { EmailOutboxService } from './email-outbox.service';

const INTERVAL_MS = 30_000;

/**
 * Sends again the emails that failed. It creates none by itself. Each email is
 * reserved in the database, so several API instances never send it twice.
 */
@Injectable()
export class EmailRetryService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(EmailRetryService.name);
  private timer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(private readonly outbox: EmailOutboxService) {}

  onApplicationBootstrap(): void {
    if (getEmailMode() !== 'noop') {
      this.timer = setInterval(() => void this.run(), INTERVAL_MS);
    }
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  private async run(): Promise<void> {
    if (this.isRunning) {
      return;
    }

    this.isRunning = true;

    try {
      await this.outbox.deliverDue();
    } catch (error: unknown) {
      reportError(error, { operation: 'email retries' });
      this.logger.error(`email retries failed: ${errorMessage(error)}`);
    } finally {
      this.isRunning = false;
    }
  }
}
