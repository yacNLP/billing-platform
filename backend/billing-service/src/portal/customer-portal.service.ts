import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { areEmailsEnabled } from '../config/env';
import { EmailOutboxService } from '../email/email-outbox.service';
import { PrismaService } from '../prisma.service';
import { endPortalAccess } from './portal-access';
import { PortalLinksService } from './portal-links.service';

export type CustomerPortalAccess = {
  /** False when the company has not opened its portal. */
  isPortalEnabled: boolean;
  isBlocked: boolean;
  /** Of the browsers that are signed in now. */
  sessions: { createdAt: Date; expiresAt: Date }[];
};

export type SentPortalLink = {
  recipient: string;
  /** Only when this installation sends no email: to hand over another way. */
  url: string | null;
};

/** The access of one customer, as the company manages it. */
@Injectable()
export class CustomerPortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly emailVerification: EmailVerificationService,
    private readonly outbox: EmailOutboxService,
    private readonly links: PortalLinksService,
  ) {}

  async getAccess(customerId: number): Promise<CustomerPortalAccess> {
    const tenantId = this.tenantContext.getTenantId();
    const { portalBlockedAt } = await this.find(this.prisma, customerId);
    const [settings, sessions] = await Promise.all([
      this.prisma.tenantSettings.findUnique({ where: { tenantId } }),
      this.prisma.portalSession.findMany({
        where: { tenantId, customerId, expiresAt: { gt: new Date() } },
        orderBy: { id: 'desc' },
        select: { createdAt: true, expiresAt: true },
      }),
    ]);

    return {
      isPortalEnabled: settings?.isPortalEnabled ?? false,
      isBlocked: portalBlockedAt !== null,
      sessions,
    };
  }

  /** Also gives back an access that was removed. */
  async sendLink(customerId: number): Promise<SentPortalLink> {
    const tenantId = this.tenantContext.getTenantId();
    await this.find(this.prisma, customerId);
    await this.emailVerification.assertVerified(
      this.tenantContext.getActorUserId(),
    );
    const { emailId, recipient, url } = await this.prisma.$transaction(
      async (tx) => {
        await lockTenant(tx, tenantId);
        const [settings, { anonymizedAt }] = await Promise.all([
          tx.tenantSettings.findUnique({ where: { tenantId } }),
          this.find(tx, customerId),
        ]);

        if (!settings?.isPortalEnabled) {
          throw new ConflictException('Open the customer portal first');
        }

        if (anonymizedAt) {
          throw new ConflictException('This customer was anonymized');
        }

        if (!(await this.links.canSend(tx, customerId))) {
          throw new HttpException(
            'This customer just received a link. Wait before sending another one.',
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }

        const customer = await tx.customer.update({
          where: { id: customerId, tenantId },
          data: { portalBlockedAt: null },
        });
        const link = await this.links.create(tx, customer, settings, {
          isRequested: false,
        });
        await this.audit(tx, AuditLogAction.PortalAccessSent, customerId);

        return { ...link, recipient: customer.email };
      },
    );
    this.outbox.deliverSoon(emailId);

    return { recipient, url: areEmailsEnabled() ? null : url };
  }

  /** Signs the customer out, and sends them no link until an admin does. */
  async remove(customerId: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const { portalBlockedAt } = await this.find(tx, customerId);
      await endPortalAccess(tx, { tenantId, customerId });

      if (portalBlockedAt) {
        return;
      }

      await tx.customer.update({
        where: { id: customerId, tenantId },
        data: { portalBlockedAt: new Date() },
      });
      await this.audit(tx, AuditLogAction.PortalAccessRemoved, customerId);
    });
  }

  private audit(
    tx: Prisma.TransactionClient,
    action: AuditLogAction,
    entityId: number,
  ): Promise<void> {
    return this.auditLogs.recordIn(tx, [
      { action, entityType: AuditLogEntityType.Customer, entityId },
    ]);
  }

  private async find(tx: Prisma.TransactionClient, id: number) {
    const customer = await tx.customer.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
      select: { anonymizedAt: true, portalBlockedAt: true },
    });

    if (!customer) {
      throw new NotFoundException(`Customer with id ${id} not found`);
    }

    return customer;
  }
}
