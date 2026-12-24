import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Invoice,
  InvoiceStatus,
  Prisma,
  RegularizationResolution,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { ResolveRegularizationDto } from './dto/resolve-regularization.dto';

/**
 * Handles the invoices issued for a period that turned out to be suspended.
 * Each one waits for the decision of an admin.
 */
@Injectable()
export class InvoiceRegularizationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async findForInvoice(invoiceId: number) {
    const tenantId = this.tenantContext.getTenantId();
    await this.findInvoice(this.prisma, invoiceId);

    return this.prisma.invoiceRegularization.findMany({
      where: { tenantId, invoiceId },
      orderBy: { id: 'desc' },
      select: {
        id: true,
        resolution: true,
        note: true,
        resolvedAt: true,
        createdAt: true,
        suspension: {
          select: {
            id: true,
            subscriptionId: true,
            suspendedAt: true,
            endedAt: true,
          },
        },
      },
    });
  }

  async resolve(
    invoiceId: number,
    { resolution, note }: ResolveRegularizationDto,
  ): Promise<Invoice> {
    return this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, this.tenantContext.getTenantId());
      const invoice = await this.findInvoice(tx, invoiceId);
      const resolved = await this.resolvePending(tx, invoice, resolution, note);

      if (!resolved) {
        throw new ConflictException(
          'This invoice has no regularization waiting for a decision',
        );
      }

      if (resolution === RegularizationResolution.VOIDED) {
        await this.voidUnpaid(tx, invoice);
      }

      if (
        resolution === RegularizationResolution.HANDLED_EXTERNALLY &&
        invoice.status !== InvoiceStatus.PAID
      ) {
        throw new BadRequestException(
          'Only a paid invoice can be refunded or credited outside RevenueOps',
        );
      }

      return this.findInvoice(tx, invoiceId);
    });
  }

  /** Returns false when the invoice was not waiting for a decision. */
  async resolvePending(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
    resolution: RegularizationResolution,
    note: string | null,
  ): Promise<boolean> {
    const { count } = await tx.invoiceRegularization.updateMany({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        invoiceId: invoice.id,
        resolvedAt: null,
      },
      data: {
        resolution,
        note,
        resolvedAt: new Date(),
        resolvedByUserId: this.tenantContext.getActorUserId(),
      },
    });

    if (count === 0) {
      return false;
    }

    await this.auditLogs.recordIn(tx, [
      {
        action: AuditLogAction.InvoiceRegularized,
        entityType: AuditLogEntityType.Invoice,
        entityId: invoice.id,
        metadata: {
          invoiceNumber: invoice.invoiceNumber,
          statusBefore: invoice.status,
          resolution,
          note,
        },
      },
    ]);

    return true;
  }

  private async voidUnpaid(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
  ): Promise<void> {
    // Conditional, because payments do not take the lock of the tenant.
    const { count } = await tx.invoice.updateMany({
      where: {
        id: invoice.id,
        tenantId: invoice.tenantId,
        status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE] },
        amountPaid: 0,
      },
      data: { status: InvoiceStatus.VOID, voidedAt: new Date() },
    });

    if (count === 0) {
      throw new ConflictException('Only an unpaid invoice can be voided');
    }

    await this.auditLogs.recordIn(tx, [
      {
        action: AuditLogAction.InvoiceVoided,
        entityType: AuditLogEntityType.Invoice,
        entityId: invoice.id,
        metadata: {
          statusBefore: invoice.status,
          statusAfter: InvoiceStatus.VOID,
          amountDue: invoice.amountDue,
          currency: invoice.currency,
        },
      },
    ]);
  }

  private async findInvoice(
    client: Prisma.TransactionClient,
    id: number,
  ): Promise<Invoice> {
    const invoice = await client.invoice.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice with id=${id} not found`);
    }

    return invoice;
  }
}
