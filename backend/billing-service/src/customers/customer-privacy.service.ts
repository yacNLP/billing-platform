import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Customer, Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { remainingAmount } from '../invoices/invoice-settlement';
import { endPortalAccess } from '../portal/portal-access';
import { PrismaService } from '../prisma.service';
import { StripeCustomersService } from '../stripe/stripe-customers.service';
import { LIVE_STATUSES } from '../subscriptions/live-statuses';

const ERASED = 'anonymized';

const SENT_EMAIL = {
  kind: true,
  recipient: true,
  subject: true,
  status: true,
  createdAt: true,
  sentAt: true,
} satisfies Prisma.EmailMessageSelect;

/** What a customer can ask about their personal data. */
@Injectable()
export class CustomerPrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly stripeCustomers: StripeCustomersService,
  ) {}

  /** All that is known about a customer, to hand over to them. */
  async export(id: number) {
    const tenantId = this.tenantContext.getTenantId();
    const customer = await this.prisma.customer.findFirst({
      where: { id, tenantId },
      include: {
        stripeCustomer: {
          select: {
            stripeCustomerId: true,
            paymentMethodType: true,
            paymentMethodLabel: true,
            autoPaySince: true,
          },
        },
        portalSessions: {
          select: { createdAt: true, expiresAt: true, userAgent: true },
        },
        emails: { select: SENT_EMAIL },
        subscriptions: {
          orderBy: { id: 'asc' },
          include: { plan: { select: { code: true, name: true } } },
        },
        invoiceDrafts: { orderBy: { id: 'asc' } },
        invoices: {
          orderBy: { id: 'asc' },
          include: {
            lines: true,
            creditNotes: { include: { lines: true } },
            payments: { include: { disputes: true } },
            refunds: true,
            emails: { select: SENT_EMAIL },
          },
        },
      },
    });

    if (!customer) {
      throw notFound(id);
    }

    await this.auditLogs.record({
      action: AuditLogAction.CustomerDataExported,
      entityType: AuditLogEntityType.Customer,
      entityId: id,
    });

    return customer;
  }

  /**
   * Erases the identity of a customer, for good. The issued invoices keep it:
   * the company has to store them unchanged for years.
   */
  async anonymize(id: number, confirmedEmail: string): Promise<Customer> {
    const tenantId = this.tenantContext.getTenantId();

    const erased = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const customer = await tx.customer.findFirst({ where: { id, tenantId } });

      if (!customer) {
        throw notFound(id);
      }

      if (customer.anonymizedAt) {
        return customer;
      }

      if (customer.email !== confirmedEmail) {
        throw new ConflictException(
          'The email does not match the customer to anonymize',
        );
      }

      await this.assertNothingInProgress(tx, id);
      await this.eraseTraces(tx, tenantId, id);
      const anonymized = await tx.customer.update({
        where: { id },
        data: {
          name: `Customer #${id}`,
          // Reserved for addresses that do not exist.
          email: `${ERASED}-${id}@example.invalid`,
          siren: null,
          vatNumber: null,
          electronicAddress: null,
          addressLine1: null,
          addressLine2: null,
          postalCode: null,
          city: null,
          areRemindersEnabled: false,
          anonymizedAt: new Date(),
        },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.CustomerAnonymized,
          entityType: AuditLogEntityType.Customer,
          entityId: id,
        },
      ]);

      return anonymized;
    });
    // When Stripe does not answer, the next job does it.
    await this.stripeCustomers.eraseAnonymized(tenantId);

    return erased;
  }

  private async assertNothingInProgress(
    tx: Prisma.TransactionClient,
    customerId: number,
  ): Promise<void> {
    const [live, invoices] = await Promise.all([
      tx.subscription.count({
        where: { customerId, status: { in: LIVE_STATUSES } },
      }),
      tx.invoice.findMany({
        where: { customerId, status: { not: 'VOID' } },
        select: { amountDue: true, amountPaid: true, amountCredited: true },
      }),
    ]);

    if (live > 0) {
      throw new ConflictException(
        'End the subscriptions of the customer first',
      );
    }

    if (invoices.some((invoice) => remainingAmount(invoice) !== 0)) {
      throw new ConflictException(
        'Settle the invoices of the customer first, and give back what they paid in excess',
      );
    }
  }

  /** Their name and address in the audit log and in the sent emails. */
  private async eraseTraces(
    tx: Prisma.TransactionClient,
    tenantId: number,
    customerId: number,
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE "AuditLog" SET "metadata" = "metadata" - 'customerName' - 'customerEmail'
      WHERE "tenantId" = ${tenantId}
        AND "entityType" = ${AuditLogEntityType.Customer}
        AND "entityId" = ${customerId}
        AND jsonb_typeof("metadata") = 'object'`;
    await tx.$executeRaw`
      UPDATE "AuditLog" SET "metadata" = "metadata" - 'recipient'
      WHERE "tenantId" = ${tenantId}
        AND "entityType" = ${AuditLogEntityType.Invoice}
        AND "entityId" IN (
          SELECT "id" FROM "Invoice" WHERE "customerId" = ${customerId}
        )
        AND jsonb_typeof("metadata") = 'object'`;
    await tx.invoiceLink.deleteMany({
      where: { tenantId, invoice: { customerId } },
    });
    await tx.invoiceDraft.deleteMany({ where: { tenantId, customerId } });
    await endPortalAccess(tx, { tenantId, customerId });
    await tx.paymentMethodSetup.deleteMany({ where: { tenantId, customerId } });
    const emails = {
      tenantId,
      OR: [{ customerId }, { invoice: { customerId } }],
    };
    // The provider can quote the address in its error.
    await tx.emailMessage.updateMany({
      where: { ...emails, status: 'FAILED' },
      data: { lastError: null },
    });
    await tx.emailMessage.updateMany({
      where: { ...emails, status: 'PENDING' },
      data: { status: 'FAILED', lastError: 'The customer was anonymized' },
    });
    await tx.emailMessage.updateMany({
      where: emails,
      // The company can write the name of the customer in the subject.
      data: {
        recipient: ERASED,
        subject: ERASED,
        content: Prisma.DbNull,
      },
    });
  }
}

function notFound(id: number): NotFoundException {
  return new NotFoundException(`Customer with id ${id} not found`);
}
