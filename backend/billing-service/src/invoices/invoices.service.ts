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
import {
  CUSTOMER_SUMMARY,
  customerMatches,
  PLAN_SUMMARY,
} from '../common/linked-entities';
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

const INVOICE_LINKS = {
  customer: CUSTOMER_SUMMARY,
  subscription: {
    select: {
      id: true,
      status: true,
      amountSnapshot: true,
      currencySnapshot: true,
      intervalSnapshot: true,
      intervalCountSnapshot: true,
      plan: PLAN_SUMMARY,
    },
  },
} satisfies Prisma.InvoiceInclude;

export type InvoiceView = Prisma.InvoiceGetPayload<{
  include: typeof INVOICE_LINKS;
}>;

const PAYABLE_STATUSES: InvoiceStatus[] = [
  InvoiceStatus.ISSUED,
  InvoiceStatus.OVERDUE,
];

type StatusChange = {
  /** Throws when the invoice cannot make this change. */
  check: (invoice: Invoice) => void;
  data: (invoice: Invoice) => Prisma.InvoiceUpdateManyMutationInput;
  then?: (tx: Prisma.TransactionClient, invoice: Invoice) => Promise<unknown>;
};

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

    if (dto.currency && dto.currency !== subscription.currencySnapshot) {
      throw new BadRequestException(
        `The invoices of this subscription are in ${subscription.currencySnapshot}`,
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

        const created = await tx.invoice.create({
          data: {
            tenantId,
            subscriptionId: subscription.id,
            customerId: customer.id,
            invoiceNumber,
            status: InvoiceStatus.ISSUED,
            currency: subscription.currencySnapshot,
            amountDue: dto.amountDue,
            amountPaid: 0,
            periodStart,
            periodEnd,
            issuedAt,
            dueAt,
          },
        });
        await this.auditLogs.recordIn(tx, [
          {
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
          },
        ]);

        return created;
      });

      this.logger.log(
        `created invoice id=${created.id} invoiceNumber=${created.invoiceNumber} customerId=${created.customerId} subscriptionId=${created.subscriptionId} tenantId=${tenantId}`,
      );

      return created;
    } catch (e: unknown) {
      this.logger.error(
        `create invoice failed customerId=${dto.customerId} subscriptionId=${dto.subscriptionId}: ${errorMessage(e)}`,
      );
      throw e;
    }
  }

  async findAll(query: InvoicesQueryDto): Promise<Paginated<InvoiceView>> {
    const tenantId = this.tenantContext.getTenantId();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const skip = (page - 1) * pageSize;

    this.logger.debug(
      `list invoices tenantId=${tenantId} page=${page} pageSize=${pageSize} status=${query.status?.join() ?? ''}`,
    );

    const where: Prisma.InvoiceWhereInput = {
      tenantId,
      ...(query.status ? { status: { in: query.status } } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.subscriptionId ? { subscriptionId: query.subscriptionId } : {}),
      ...(query.search
        ? {
            OR: [
              {
                invoiceNumber: { contains: query.search, mode: 'insensitive' },
              },
              { customer: customerMatches(query.search) },
            ],
          }
        : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: pageSize,
        include: INVOICE_LINKS,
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

  async findOne(id: number): Promise<InvoiceView> {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
      include: INVOICE_LINKS,
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice with id=${id} not found`);
    }

    return invoice;
  }

  async markAsPaid(id: number): Promise<Invoice> {
    const updated = await this.changeStatus(
      id,
      AuditLogAction.InvoiceMarkedPaid,
      {
        check: (invoice) => {
          if (!PAYABLE_STATUSES.includes(invoice.status)) {
            throw new BadRequestException(
              'Only issued or overdue invoices can be marked as paid',
            );
          }
        },
        data: (invoice) => ({
          status: InvoiceStatus.PAID,
          amountPaid: invoice.amountDue,
          paidAt: new Date(),
        }),
      },
    );

    await this.subscriptionRecovery.recoverIfSettled(updated.subscriptionId);

    return updated;
  }

  async markAsVoid(id: number): Promise<Invoice> {
    return this.changeStatus(id, AuditLogAction.InvoiceVoided, {
      check: (invoice) => {
        if (invoice.status !== InvoiceStatus.ISSUED) {
          throw new BadRequestException('Only issued invoices can be voided');
        }

        if (invoice.amountPaid > 0) {
          throw new ConflictException(
            'An invoice with a recorded payment cannot be voided',
          );
        }
      },
      data: () => ({ status: InvoiceStatus.VOID, voidedAt: new Date() }),
      // Voiding is one of the decisions that a regularization waits for.
      then: (tx, invoice) =>
        this.regularization.resolvePending(
          tx,
          invoice,
          RegularizationResolution.VOIDED,
          null,
        ),
    });
  }

  async markAsOverdue(id: number): Promise<Invoice> {
    return this.changeStatus(id, AuditLogAction.InvoiceMarkedOverdue, {
      check: (invoice) => {
        if (invoice.status !== InvoiceStatus.ISSUED) {
          throw new BadRequestException(
            'Only issued invoices can be marked as overdue',
          );
        }

        if (invoice.dueAt >= new Date()) {
          throw new BadRequestException(
            'Only past-due invoices can be marked as overdue',
          );
        }
      },
      data: () => ({ status: InvoiceStatus.OVERDUE }),
    });
  }

  /** Checks, changes and audits one invoice, or does nothing at all. */
  private async changeStatus(
    id: number,
    action: AuditLogAction,
    { check, data, then }: StatusChange,
  ): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();

    const updated = await this.prisma.$transaction(async (tx) => {
      const invoice = await this.findInvoiceOrThrow(id, tenantId, tx);
      check(invoice);
      await lockTenant(tx, tenantId);

      const { count } = await tx.invoice.updateMany({
        where: {
          id,
          tenantId,
          status: invoice.status,
          amountPaid: invoice.amountPaid,
        },
        data: data(invoice),
      });

      if (count === 0) {
        throw new ConflictException(INVOICE_CHANGED_MESSAGE);
      }

      await then?.(tx, invoice);
      const updated = await this.findInvoiceOrThrow(id, tenantId, tx);
      await this.auditLogs.recordIn(tx, [
        {
          action,
          entityType: AuditLogEntityType.Invoice,
          entityId: id,
          metadata: {
            invoiceNumber: updated.invoiceNumber,
            statusBefore: invoice.status,
            statusAfter: updated.status,
            dueAt: updated.dueAt.toISOString(),
            amountDue: updated.amountDue,
            amountPaid: updated.amountPaid,
            currency: updated.currency,
          },
        },
      ]);

      return updated;
    });

    this.logger.log(`${action} id=${id} tenantId=${tenantId}`);

    return updated;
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
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<Invoice> {
    const invoice = await client.invoice.findFirst({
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
