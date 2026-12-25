import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Invoice,
  InvoiceStatus,
  Prisma,
  RegularizationResolution,
} from '@prisma/client';
import { Paginated } from '../common/dto/paginated.type';
import { errorMessage } from '../common/error.util';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { SubscriptionRecoveryService } from '../subscriptions/subscription-recovery.service';
import { InvoiceRegularizationService } from './invoice-regularization.service';
import { nextInvoiceNumber } from './invoice-number';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { InvoicesQueryDto } from './dto/invoices-query.dto';

const INVOICE_CHANGED_MESSAGE =
  'Invoice was updated by another operation. Reload it and try again.';

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly subscriptionRecovery: SubscriptionRecoveryService,
    private readonly regularization: InvoiceRegularizationService,
  ) {}

  async create(dto: CreateInvoiceDto): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    const dueAt = new Date(dto.dueAt);
    const issuedAt = dto.issuedAt ? new Date(dto.issuedAt) : new Date();

    this.logger.debug(
      `create invoice tenantId=${tenantId} customerId=${dto.customerId} subscriptionId=${dto.subscriptionId}`,
    );

    if (
      Number.isNaN(periodStart.getTime()) ||
      Number.isNaN(periodEnd.getTime()) ||
      Number.isNaN(dueAt.getTime()) ||
      Number.isNaN(issuedAt.getTime())
    ) {
      throw new BadRequestException(
        'Invalid periodStart, periodEnd, dueAt, or issuedAt',
      );
    }

    if (dto.amountDue <= 0) {
      throw new BadRequestException('amountDue must be greater than 0');
    }

    if (periodEnd <= periodStart) {
      throw new BadRequestException('periodEnd must be after periodStart');
    }

    if (dueAt < issuedAt) {
      throw new BadRequestException(
        'dueAt must be greater than or equal to issuedAt',
      );
    }

    const customer = await this.prisma.customer.findFirst({
      where: {
        id: dto.customerId,
        tenantId,
      },
    });

    if (!customer) {
      throw new BadRequestException('Invalid customerId');
    }

    const subscription = await this.prisma.subscription.findFirst({
      where: {
        id: dto.subscriptionId,
        tenantId,
      },
    });

    if (!subscription) {
      throw new BadRequestException('Invalid subscriptionId');
    }

    if (subscription.customerId !== dto.customerId) {
      throw new BadRequestException(
        'subscription.customerId does not match customerId',
      );
    }

    // Compared by day, because the dashboard sends dates without a time.
    if (
      subscription.trialEnd &&
      periodStart < startOfUtcDay(subscription.trialEnd)
    ) {
      throw new BadRequestException(
        `The free trial of this subscription, until ${subscription.trialEnd.toISOString()}, cannot be billed`,
      );
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const invoiceNumber = await nextInvoiceNumber(tx, tenantId);

        // Checked under the lock taken by nextInvoiceNumber, so that two
        // concurrent requests cannot both bill overlapping periods.
        await this.assertNotSuspended(tx, subscription.id, periodStart);

        const overlappingInvoice = await tx.invoice.findFirst({
          where: {
            tenantId,
            subscriptionId: subscription.id,
            periodStart: { lt: periodEnd },
            periodEnd: { gt: periodStart },
          },
          select: { id: true },
        });

        if (overlappingInvoice) {
          throw new ConflictException(
            'Invoice period overlaps an existing invoice for this subscription',
          );
        }

        return tx.invoice.create({
          data: {
            tenantId,
            subscriptionId: subscription.id,
            customerId: customer.id,
            invoiceNumber,
            status: InvoiceStatus.ISSUED,
            currency: dto.currency ?? subscription.currencySnapshot,
            amountDue: dto.amountDue,
            amountPaid: 0,
            periodStart,
            periodEnd,
            issuedAt,
            dueAt,
          },
        });
      });

      this.logger.log(
        `created invoice id=${created.id} invoiceNumber=${created.invoiceNumber} customerId=${created.customerId} subscriptionId=${created.subscriptionId} tenantId=${tenantId}`,
      );
      await this.auditLogs.record({
        action: AuditLogAction.InvoiceCreated,
        entityType: AuditLogEntityType.Invoice,
        entityId: created.id,
        metadata: {
          customerId: created.customerId,
          subscriptionId: created.subscriptionId,
          invoiceNumber: created.invoiceNumber,
          amountDue: created.amountDue,
          currency: created.currency,
          periodStart: created.periodStart.toISOString(),
          periodEnd: created.periodEnd.toISOString(),
        },
      });

      return created;
    } catch (e: unknown) {
      this.logger.error(
        `create invoice failed customerId=${dto.customerId} subscriptionId=${dto.subscriptionId}: ${errorMessage(e)}`,
      );
      throw e;
    }
  }

  async findAll(query: InvoicesQueryDto): Promise<Paginated<Invoice>> {
    const tenantId = this.tenantContext.getTenantId();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const skip = (page - 1) * pageSize;

    this.logger.debug(
      `list invoices tenantId=${tenantId} page=${page} pageSize=${pageSize} status=${query.status ?? ''}`,
    );

    const where: Prisma.InvoiceWhereInput = {
      tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.subscriptionId ? { subscriptionId: query.subscriptionId } : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
    ]);

    const totalPages = Math.ceil(total / pageSize);

    return {
      data,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  async findOne(id: number): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();

    this.logger.debug(`get invoice id=${id} tenantId=${tenantId}`);
    return this.findInvoiceOrThrow(id, tenantId);
  }

  async markAsPaid(id: number): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();

    this.logger.debug(`mark invoice as paid id=${id} tenantId=${tenantId}`);
    const invoice = await this.findInvoiceOrThrow(id, tenantId);

    if (
      invoice.status !== InvoiceStatus.ISSUED &&
      invoice.status !== InvoiceStatus.OVERDUE
    ) {
      throw new BadRequestException(
        'Only issued or overdue invoices can be marked as paid',
      );
    }

    const now = new Date();

    try {
      const result = await this.prisma.invoice.updateMany({
        where: {
          id: invoice.id,
          tenantId,
          status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE] },
        },
        data: {
          status: InvoiceStatus.PAID,
          amountPaid: invoice.amountDue,
          paidAt: now,
        },
      });

      if (result.count === 0) {
        throw new ConflictException(INVOICE_CHANGED_MESSAGE);
      }

      const updated = await this.findInvoiceOrThrow(invoice.id, tenantId);

      this.logger.log(
        `marked invoice id=${updated.id} as paid tenantId=${tenantId}`,
      );
      await this.auditLogs.record({
        action: AuditLogAction.InvoiceMarkedPaid,
        entityType: AuditLogEntityType.Invoice,
        entityId: updated.id,
        metadata: {
          statusBefore: invoice.status,
          statusAfter: updated.status,
          amountDue: updated.amountDue,
          amountPaid: updated.amountPaid,
          currency: updated.currency,
        },
      });

      await this.subscriptionRecovery.recoverIfSettled(updated.subscriptionId);

      return updated;
    } catch (e: unknown) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2025'
      ) {
        this.logger.warn(`Invoice with id=${id} not found`);
        throw new NotFoundException(`Invoice with id=${id} not found`);
      }

      this.logger.error(
        `mark invoice as paid failed id=${id}: ${errorMessage(e)}`,
      );
      throw e;
    }
  }

  async markAsVoid(id: number): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();

    this.logger.debug(`mark invoice as void id=${id} tenantId=${tenantId}`);
    const invoice = await this.findInvoiceOrThrow(id, tenantId);

    if (invoice.status !== InvoiceStatus.ISSUED) {
      throw new BadRequestException('Only issued invoices can be voided');
    }

    if (invoice.amountPaid > 0) {
      throw new ConflictException(
        'An invoice with a recorded payment cannot be voided',
      );
    }

    const now = new Date();

    try {
      await this.prisma.$transaction(async (tx) => {
        await lockTenant(tx, tenantId);
        const result = await tx.invoice.updateMany({
          where: {
            id: invoice.id,
            tenantId,
            status: InvoiceStatus.ISSUED,
            amountPaid: 0,
          },
          data: {
            status: InvoiceStatus.VOID,
            voidedAt: now,
          },
        });

        if (result.count === 0) {
          throw new ConflictException(INVOICE_CHANGED_MESSAGE);
        }

        // Voiding is one of the decisions that a regularization waits for.
        await this.regularization.resolvePending(
          tx,
          invoice,
          RegularizationResolution.VOIDED,
          null,
        );
      });

      const updated = await this.findInvoiceOrThrow(invoice.id, tenantId);

      this.logger.log(
        `marked invoice id=${updated.id} as void tenantId=${tenantId}`,
      );
      await this.auditLogs.record({
        action: AuditLogAction.InvoiceVoided,
        entityType: AuditLogEntityType.Invoice,
        entityId: updated.id,
        metadata: {
          statusBefore: invoice.status,
          statusAfter: updated.status,
          amountDue: updated.amountDue,
          currency: updated.currency,
        },
      });

      return updated;
    } catch (e: unknown) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2025'
      ) {
        this.logger.warn(`Invoice with id=${id} not found`);
        throw new NotFoundException(`Invoice with id=${id} not found`);
      }

      this.logger.error(
        `mark invoice as void failed id=${id}: ${errorMessage(e)}`,
      );
      throw e;
    }
  }

  async markAsOverdue(id: number): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();
    const now = new Date();

    this.logger.debug(`mark invoice as overdue id=${id} tenantId=${tenantId}`);
    const invoice = await this.findInvoiceOrThrow(id, tenantId);

    if (invoice.status !== InvoiceStatus.ISSUED) {
      throw new BadRequestException(
        'Only issued invoices can be marked as overdue',
      );
    }

    if (invoice.dueAt >= now) {
      throw new BadRequestException(
        'Only past-due invoices can be marked as overdue',
      );
    }

    try {
      const result = await this.prisma.invoice.updateMany({
        where: {
          id: invoice.id,
          tenantId,
          status: InvoiceStatus.ISSUED,
        },
        data: {
          status: InvoiceStatus.OVERDUE,
        },
      });

      if (result.count === 0) {
        throw new ConflictException(INVOICE_CHANGED_MESSAGE);
      }

      const updated = await this.findInvoiceOrThrow(invoice.id, tenantId);

      this.logger.log(
        `marked invoice id=${updated.id} as overdue tenantId=${tenantId}`,
      );
      await this.auditLogs.record({
        action: AuditLogAction.InvoiceMarkedOverdue,
        entityType: AuditLogEntityType.Invoice,
        entityId: updated.id,
        metadata: {
          invoiceNumber: updated.invoiceNumber,
          statusBefore: invoice.status,
          statusAfter: updated.status,
          dueAt: updated.dueAt.toISOString(),
          amountDue: updated.amountDue,
          amountPaid: updated.amountPaid,
          currency: updated.currency,
        },
      });

      return updated;
    } catch (e: unknown) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2025'
      ) {
        this.logger.warn(`Invoice with id=${id} not found`);
        throw new NotFoundException(`Invoice with id=${id} not found`);
      }

      this.logger.error(
        `mark invoice as overdue failed id=${id}: ${errorMessage(e)}`,
      );
      throw e;
    }
  }

  async markOverdueInvoices(): Promise<number> {
    const summary = await this.runMarkOverdueInvoicesJob();
    return summary.updated;
  }

  async runMarkOverdueInvoicesJob(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    const now = new Date();

    this.logger.debug(`mark overdue invoices tenantId=${tenantId}`);

    const scanned = await this.prisma.invoice.count({
      where: {
        tenantId,
        status: InvoiceStatus.ISSUED,
      },
    });

    const result = await this.prisma.invoice.updateMany({
      where: {
        tenantId,
        status: InvoiceStatus.ISSUED,
        dueAt: {
          lt: now,
        },
      },
      data: {
        status: InvoiceStatus.OVERDUE,
      },
    });

    this.logger.log(
      `marked overdue invoices tenantId=${tenantId} updatedCount=${result.count}`,
    );

    return {
      scanned,
      updated: result.count,
      skipped: scanned - result.count,
      failed: 0,
    };
  }

  /** A period that starts while the service is suspended is not billed. */
  private async assertNotSuspended(
    tx: Prisma.TransactionClient,
    subscriptionId: number,
    periodStart: Date,
  ): Promise<void> {
    const suspension = await tx.subscriptionSuspension.findFirst({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        subscriptionId,
        suspendedAt: { lte: periodStart },
        OR: [{ endedAt: null }, { endedAt: { gt: periodStart } }],
      },
      select: { id: true },
    });

    if (suspension) {
      throw new ConflictException(
        'The service was suspended when this period starts, so it cannot be billed',
      );
    }
  }

  private async findInvoiceOrThrow(
    id: number,
    tenantId: number,
  ): Promise<Invoice> {
    const invoice = await this.prisma.invoice.findFirst({
      where: {
        id,
        tenantId,
      },
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice with id=${id} not found`);
    }

    return invoice;
  }
}

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}
