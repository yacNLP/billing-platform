import { Injectable } from '@nestjs/common';
import { Customer, Prisma, TenantSettings } from '@prisma/client';
import { createSecretToken } from '../auth/secret-token';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { portalUrl } from './portal-access';
import { portalAccessEmail } from './portal-emails';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Asked by the customer, who is reading their emails. */
const REQUESTED_MINUTES = 30;
/** Sent by the company, to somebody who does not expect it. */
const SENT_DAYS = 7;
/** Protects the mailbox of the customer. */
const MAX_PER_HOUR = 5;

/** Writes the personal links that open the portal. */
@Injectable()
export class PortalLinksService {
  constructor(private readonly outbox: EmailOutboxService) {}

  /** False when the customer received one a moment ago, or many recently. */
  async canSend(
    tx: Prisma.TransactionClient,
    customerId: number,
  ): Promise<boolean> {
    const recent = await tx.portalLink.findMany({
      where: { customerId, createdAt: { gt: minutesAgo(60) } },
      select: { createdAt: true },
    });

    return (
      recent.length < MAX_PER_HOUR &&
      recent.every(({ createdAt }) => createdAt <= minutesAgo(1))
    );
  }

  /** The email leaves after the commit, with `deliver`. */
  async create(
    tx: Prisma.TransactionClient,
    customer: Customer,
    settings: TenantSettings,
    { isRequested }: { isRequested: boolean },
  ): Promise<{ emailId: number; url: string }> {
    const { id: customerId, tenantId } = customer;
    const { token, tokenHash } = createSecretToken();
    const expiresAt = new Date(
      Date.now() +
        (isRequested ? REQUESTED_MINUTES * MINUTE_MS : SENT_DAYS * DAY_MS),
    );
    // Kept for an hour to count them. The previous ones stay valid: a stranger
    // who asks for links must not cancel the one that was just received.
    await tx.portalLink.deleteMany({
      where: {
        customerId,
        expiresAt: { lt: new Date() },
        createdAt: { lt: minutesAgo(60) },
      },
    });
    await tx.portalLink.create({
      data: { tenantId, customerId, tokenHash, expiresAt },
    });
    // After the #, which browsers send to no server: no log can hold the token.
    const url = `${portalUrl(settings)}#${token}`;
    const emailId = await this.outbox.queue(tx, {
      tenantId,
      customerId,
      kind: 'portal_access',
      recipient: customer.email,
      replyTo: settings.billingEmail,
      expiresAt,
      ...portalAccessEmail(toLocale(customer.locale), {
        companyName: settings.companyName,
        days: SENT_DAYS,
        isRequested,
        minutes: REQUESTED_MINUTES,
        url,
      }),
    });

    return { emailId, url };
  }
}

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * MINUTE_MS);
}
