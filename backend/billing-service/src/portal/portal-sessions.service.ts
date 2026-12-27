import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Customer, Prisma, TenantSettings } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { createSecretToken, hashSecretToken } from '../auth/secret-token';
import { errorMessage } from '../common/error.util';
import { lockTenant } from '../common/tenant/lock-tenant';
import { EmailOutboxService } from '../email/email-outbox.service';
import { PrismaService } from '../prisma.service';
import { PortalLinksService } from './portal-links.service';

/** Then the customer asks for another link. */
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

/** The customers that can open the portal of their company now. */
const ADMITTED = {
  anonymizedAt: null,
  portalBlockedAt: null,
  tenant: { closedAt: null, settings: { isPortalEnabled: true } },
} satisfies Prisma.CustomerWhereInput;

export type OpenedPortal = { token: string; expiresAt: Date };

/**
 * Who opens the portal. There is no password: receiving the emails of the
 * customer proves enough, and leaves nothing to steal nor to forget.
 */
@Injectable()
export class PortalSessionsService {
  private readonly logger = new Logger(PortalSessionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: EmailOutboxService,
    private readonly links: PortalLinksService,
  ) {}

  /** What anybody who has the address of the portal can see. */
  async describe(portalKey: string): Promise<{ companyName: string }> {
    const { companyName } = await this.findCompany(portalKey);

    return { companyName };
  }

  /** Never says whether the company has this customer. */
  async requestLink(portalKey: string, email: string): Promise<void> {
    const settings = await this.findCompany(portalKey);
    // Not awaited, for the same reason: the time of the answer would say it.
    void this.sendLinks(settings, email).catch((error: unknown) => {
      this.logger.error(
        `portal link failed tenantId=${settings.tenantId}: ${errorMessage(error)}`,
      );
    });
  }

  /** Exchanges the link of the email for a session. It works once. */
  async open(linkToken: string, userAgent?: string): Promise<OpenedPortal> {
    const tokenHash = hashSecretToken(linkToken);
    const now = new Date();
    const { token, tokenHash: sessionHash } = createSecretToken();
    const expiresAt = new Date(now.getTime() + SESSION_MS);

    await this.prisma.$transaction(async (tx) => {
      const link = await tx.portalLink.findFirst({
        where: { tokenHash, customer: ADMITTED },
      });
      // Of simultaneous requests, only one gets through.
      const { count } = await tx.portalLink.deleteMany({
        where: { id: link?.id ?? 0, expiresAt: { gt: now } },
      });

      if (!link || count === 0) {
        throw new BadRequestException(
          'This link has expired or was already used',
        );
      }

      const { customerId, tenantId } = link;
      await tx.portalSession.deleteMany({
        where: { customerId, expiresAt: { lt: now } },
      });
      await tx.portalSession.create({
        data: {
          tenantId,
          customerId,
          tokenHash: sessionHash,
          expiresAt,
          userAgent: userAgent?.slice(0, 300),
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId,
          action: AuditLogAction.PortalOpened,
          entityType: AuditLogEntityType.Customer,
          entityId: customerId,
          metadata: { by: 'customer' },
        },
      });
    });

    return { token, expiresAt };
  }

  /** Read on every request: an access that was removed ends at once. */
  async find(token: string) {
    return this.prisma.portalSession.findFirst({
      where: {
        tokenHash: hashSecretToken(token),
        expiresAt: { gt: new Date() },
        customer: ADMITTED,
      },
      select: { customerId: true, tenantId: true },
    });
  }

  async close(token: string): Promise<void> {
    await this.prisma.portalSession.deleteMany({
      where: { tokenHash: hashSecretToken(token) },
    });
  }

  private async sendLinks(
    settings: TenantSettings,
    email: string,
  ): Promise<void> {
    const { tenantId } = settings;
    const emailIds = await this.prisma.$transaction(async (tx) => {
      // Two requests at once must not both think they are the first.
      await lockTenant(tx, tenantId);
      const sent: number[] = [];

      for (const customer of await findByEmail(tx, tenantId, email)) {
        if (await this.links.canSend(tx, customer.id)) {
          const { emailId } = await this.links.create(tx, customer, settings, {
            isRequested: true,
          });
          sent.push(emailId);
        }
      }

      return sent;
    });

    for (const emailId of emailIds) {
      this.outbox.deliverSoon(emailId);
    }
  }

  private async findCompany(portalKey: string): Promise<TenantSettings> {
    const settings = await this.prisma.tenantSettings.findFirst({
      where: { portalKey, isPortalEnabled: true, tenant: { closedAt: null } },
    });

    if (!settings) {
      throw new NotFoundException('This customer area does not exist');
    }

    return settings;
  }
}

/** People do not always write their address with the same capitals. */
async function findByEmail(
  tx: Prisma.TransactionClient,
  tenantId: number,
  email: string,
): Promise<Customer[]> {
  const customers = await tx.customer.findMany({
    where: {
      ...ADMITTED,
      tenantId,
      email: { equals: email, mode: 'insensitive' },
    },
  });

  // The database takes "_" for any character in such a search.
  return customers.filter(
    (customer) => customer.email.toLowerCase() === email.toLowerCase(),
  );
}
