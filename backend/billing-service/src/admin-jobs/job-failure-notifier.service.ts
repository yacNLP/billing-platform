import { Injectable, Logger } from '@nestjs/common';
import { errorMessage } from '../common/error.util';
import { areEmailsEnabled, getFrontendUrl } from '../config/env';
import { jobFailureEmail } from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';

const KIND = 'job_failure';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Tells the admins of a company that a scheduled job needs them, once a day. */
@Injectable()
export class JobFailureNotifier {
  private readonly logger = new Logger(JobFailureNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: EmailOutboxService,
  ) {}

  async notify(tenantId: number): Promise<void> {
    // The action center shows the failure in any case.
    if (!areEmailsEnabled()) {
      return;
    }

    try {
      const already = await this.prisma.emailMessage.count({
        where: {
          tenantId,
          kind: KIND,
          createdAt: { gt: new Date(Date.now() - DAY_MS) },
        },
      });

      if (already > 0) {
        return;
      }

      const admins = await this.prisma.user.findMany({
        where: {
          memberships: { some: { tenantId, role: 'ADMIN' } },
          emailVerifiedAt: { not: null },
        },
        select: { email: true, locale: true },
      });

      for (const { email, locale } of admins) {
        const id = await this.outbox.queue(this.prisma, {
          tenantId,
          kind: KIND,
          recipient: email,
          ...jobFailureEmail(
            toLocale(locale),
            `${getFrontendUrl()}/admin-jobs`,
          ),
        });
        this.outbox.deliverSoon(id);
      }
    } catch (error: unknown) {
      this.logger.error(`job failure not notified: ${errorMessage(error)}`);
    }
  }
}
