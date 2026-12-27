import { randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InvoiceStatus } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { getFrontendUrl } from '../config/env';
import { PrismaService } from '../prisma.service';
import { StripeClient } from '../stripe/stripe-client.service';

/** The secret addresses that let a customer see and pay an invoice. */
@Injectable()
export class InvoiceLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly stripe: StripeClient,
  ) {}

  async getUrl(invoiceId: number): Promise<{ url: string }> {
    const tenantId = this.tenantContext.getTenantId();
    await this.assertInvoice(tenantId, invoiceId);
    const { token } = await this.prisma.invoiceLink.upsert({
      where: { invoiceId, tenantId },
      create: { tenantId, invoiceId, token: newToken() },
      update: {},
    });

    return { url: toUrl(token) };
  }

  /** The previous address stops working, for one sent to the wrong person. */
  async renew(invoiceId: number): Promise<{ url: string }> {
    const tenantId = this.tenantContext.getTenantId();
    await this.assertInvoice(tenantId, invoiceId);
    const token = newToken();
    await this.prisma.$transaction(async (tx) => {
      await tx.invoiceLink.upsert({
        where: { invoiceId, tenantId },
        create: { tenantId, invoiceId, token },
        update: { token },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.PaymentLinkRenewed,
          entityType: AuditLogEntityType.Invoice,
          entityId: invoiceId,
        },
      ]);
    });

    return { url: toUrl(token) };
  }

  /** For the emails: null when the customer could not pay there. */
  async getPaymentUrl(invoice: {
    id: number;
    status: InvoiceStatus;
  }): Promise<string | null> {
    if (
      !this.stripe.isEnabled ||
      invoice.status === InvoiceStatus.PAID ||
      invoice.status === InvoiceStatus.VOID
    ) {
      return null;
    }

    const account = await this.prisma.stripeAccount.count({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        disconnectedAt: null,
        chargesEnabled: true,
        isLive: this.stripe.isLive,
      },
    });

    return account > 0 ? (await this.getUrl(invoice.id)).url : null;
  }

  private async assertInvoice(tenantId: number, id: number): Promise<void> {
    const count = await this.prisma.invoice.count({ where: { id, tenantId } });

    if (count === 0) {
      throw new NotFoundException(`Invoice with id=${id} not found`);
    }
  }
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** After the #, which browsers send to no server: no log can hold the token. */
function toUrl(token: string): string {
  return `${getFrontendUrl()}/pay#${token}`;
}
