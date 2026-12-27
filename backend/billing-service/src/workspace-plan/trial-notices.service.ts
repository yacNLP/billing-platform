import { Injectable, Logger } from '@nestjs/common';
import { processEach } from '../common/process-each';
import { areEmailsEnabled, getFrontendUrl } from '../config/env';
import { trialEndingEmail } from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';

const NOTICE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Warns the owner, once, that the trial of their workspace is about to end. */
@Injectable()
export class TrialNoticesService {
  private readonly logger = new Logger(TrialNoticesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: EmailOutboxService,
  ) {}

  async send(now = new Date()) {
    if (!areEmailsEnabled()) {
      return;
    }

    const plans = await this.prisma.workspacePlan.findMany({
      where: {
        status: 'TRIALING',
        stripeSubscriptionId: null,
        trialNoticeAt: null,
        trialEndsAt: {
          gt: now,
          lte: new Date(now.getTime() + NOTICE_DAYS * DAY_MS),
        },
        tenant: { closedAt: null },
      },
      select: {
        id: true,
        tenantId: true,
        trialEndsAt: true,
        tenant: {
          select: {
            memberships: {
              where: {
                isOwner: true,
                user: { emailVerifiedAt: { not: null } },
              },
              select: { user: { select: { email: true, locale: true } } },
            },
          },
        },
      },
    });

    await processEach(plans, 'trial notice', this.logger, async (plan) => {
      const owner = plan.tenant.memberships[0]?.user;

      if (!owner) {
        return false;
      }

      const emailId = await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.workspacePlan.updateMany({
          where: { id: plan.id, trialNoticeAt: null },
          data: { trialNoticeAt: now },
        });

        return count === 0
          ? null
          : this.outbox.queue(tx, {
              tenantId: plan.tenantId,
              kind: 'trial_ending',
              recipient: owner.email,
              expiresAt: plan.trialEndsAt!,
              ...trialEndingEmail(
                toLocale(owner.locale),
                plan.trialEndsAt!,
                `${getFrontendUrl()}/settings/plan`,
              ),
            });
      });

      if (emailId === null) {
        return false;
      }

      this.outbox.deliverSoon(emailId);
      return true;
    });
  }
}
