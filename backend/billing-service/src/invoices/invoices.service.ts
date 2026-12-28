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
  VatRegime,
} from '@prisma/client';
import { Paginated } from '../common/dto/paginated.type';
import { errorMessage } from '../common/error.util';
import { CUSTOMER_SUMMARY, PLAN_SUMMARY } from '../common/linked-entities';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { OpenCheckoutsService } from '../stripe/open-checkouts.service';
import { SubscriptionRecoveryService } from '../subscriptions/subscription-recovery.service';
import { InvoiceRegularizationService } from './invoice-regularization.service';
import { recordPayment } from '../payments/record-payment';
import { CreditNotesService } from './credit-notes.service';
import { ResolveRegularizationDto } from './dto/resolve-regularization.dto';
import { lockInvoice, remainingAmount } from './invoice-settlement';
import {
  type InvoiceInput,
  InvoiceLineInput,
  issueInvoice,
  subscriptionLineText,
} from './issue-invoice';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { findMissingDetails, isComplete } from './invoice-requirements';
import { assertLines } from './invoice-lines';
import { invoiceFilter } from './invoice-filter';
import { InvoicesQueryDto } from './dto/invoices-query.dto';

const INVOICE_LINKS = {
  customer: CUSTOMER_SUMMARY,
  subscription: {
    select: {
      id: true,
      status: true,
      amountSnapshot: true,
      quantity: true,
      currencySnapshot: true,
      intervalSnapshot: true,
      intervalCountSnapshot: true,
      plan: PLAN_SUMMARY,
    },
  },
} satisfies Prisma.InvoiceInclude;

export const ONLINE_PAYMENT_SUMMARY = {
  origin: true,
  status: true,
  amount: true,
  currency: true,
  paymentMethodType: true,
  feeAmount: true,
  createdAt: true,
} satisfies Prisma.OnlinePaymentSelect;

/** What happened to the amount of an invoice since its issue. */
const INVOICE_DETAILS = {
  ...INVOICE_LINKS,
  lines: { orderBy: { position: 'asc' } },
  creditNotes: {
    orderBy: { id: 'asc' },
    omit: { snapshot: true },
    include: { lines: { orderBy: { position: 'asc' } } },
  },
  payments: {
    orderBy: { id: 'asc' },
    include: {
      onlinePayment: { select: ONLINE_PAYMENT_SUMMARY },
      disputes: { orderBy: { id: 'asc' } },
    },
  },
  refunds: { orderBy: { id: 'asc' } },
  onlinePayments: {
    where: { status: { in: ['OPEN', 'PROCESSING'] } },
    select: ONLINE_PAYMENT_SUMMARY,
  },
} satisfies Prisma.InvoiceInclude;

export type InvoiceView = Prisma.InvoiceGetPayload<{
  include: typeof INVOICE_LINKS;
  omit: { snapshot: true };
}>;

export type InvoiceDetails = Prisma.InvoiceGetPayload<{
  include: typeof INVOICE_DETAILS;
}>;

const PAYABLE_STATUSES: InvoiceStatus[] = [
  InvoiceStatus.ISSUED,
  InvoiceStatus.OVERDUE,
];

const VOID_REASON = 'Invoice canceled';

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly subscriptionRecovery: SubscriptionRecoveryService,
    private readonly regularization: InvoiceRegularizationService,
    private readonly creditNotes: CreditNotesService,
    private readonly openCheckouts: OpenCheckoutsService,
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
      include: { plan: PLAN_SUMMARY },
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
        // Two concurrent requests cannot both bill overlapping periods.
        await lockTenant(tx, tenantId);
        const settings = await tx.tenantSettings.findUnique({
          where: { tenantId },
          select: { vatRegime: true },
        });

        await this.assertChronological(tx, issuedAt);

        await this.assertNotSuspended(tx, subscription.id, periodStart);

        const overlappingInvoice = await tx.invoice.findFirst({
          where: {
            tenantId,
            subscriptionId: subscription.id,
            // What a change added is not the period itself.
            subscriptionChangeId: null,
            periodStart: { lt: periodEnd },
            periodEnd: { gt: periodStart },
            // The period of a canceled invoice can be billed again, to correct it.
            status: { not: InvoiceStatus.VOID },
            amountCredited: { lt: this.prisma.invoice.fields.amountDue },
          },
          select: { id: true },
        });

        if (overlappingInvoice) {
          throw new ConflictException(
            'Invoice period overlaps an existing invoice for this subscription',
          );
        }

        const created = await issueInvoice(tx, {
          tenantId,
          subscriptionId: subscription.id,
          customerId: customer.id,
          currency: subscription.currencySnapshot,
          periodStart,
          periodEnd,
          issuedAt,
          dueAt,
          lines: linesOf(dto, settings?.vatRegime ?? null, () =>
            subscriptionLineText(
              subscription.plan.name,
              { periodStart, periodEnd },
              customer.locale,
            ),
          ),
        });
        await this.recordCreation(tx, created);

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

  /**
   * An invoice of its own, for a website or an installation: no subscription, so
   * it never counts in the MRR. The caller holds the lock of the tenant.
   */
  async issueOneOff(
    tx: Prisma.TransactionClient,
    input: Omit<InvoiceInput, 'tenantId' | 'subscriptionId'>,
  ): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();
    const settings = await tx.tenantSettings.findUnique({
      where: { tenantId },
      select: { vatRegime: true },
    });
    assertLines(input.lines, settings?.vatRegime ?? null);

    if (input.dueAt < startOfUtcDay(input.issuedAt)) {
      throw new BadRequestException('The due date is before the issue date');
    }

    await this.assertChronological(tx, input.issuedAt);
    const created = await issueInvoice(tx, {
      ...input,
      tenantId,
      subscriptionId: null,
    });
    await this.recordCreation(tx, created);

    return created;
  }

  /** What to complete before an invoice of a customer can be issued. */
  async findRequirements(customerId?: number) {
    const tenantId = this.tenantContext.getTenantId();
    const getMissing = await findMissingDetails(
      this.prisma,
      tenantId,
      customerId ? [customerId] : [],
    );
    const { missing } = getMissing(customerId ?? 0);

    return { canIssue: isComplete(missing), missing };
  }

  async findAll(query: InvoicesQueryDto): Promise<Paginated<InvoiceView>> {
    const tenantId = this.tenantContext.getTenantId();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const skip = (page - 1) * pageSize;

    this.logger.debug(
      `list invoices tenantId=${tenantId} page=${page} pageSize=${pageSize} status=${query.status?.join() ?? ''}`,
    );

    const where = invoiceFilter(tenantId, query);

    const [total, data] = await this.prisma.$transaction([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: pageSize,
        include: INVOICE_LINKS,
        omit: { snapshot: true },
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

  async findOne(id: number): Promise<InvoiceDetails> {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
      include: INVOICE_DETAILS,
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice with id=${id} not found`);
    }

    return invoice;
  }

  /** Records what remains due as received today. */
  async markAsPaid(id: number): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();
    const updated = await this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, id);

      if (!PAYABLE_STATUSES.includes(invoice.status)) {
        throw new BadRequestException(
          'Only issued or overdue invoices can be marked as paid',
        );
      }

      const { invoice: updated, payment } = await recordPayment(tx, invoice, {
        amount: remainingAmount(invoice),
        paidAt: new Date(),
        provider: 'manual',
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.InvoiceMarkedPaid,
          entityType: AuditLogEntityType.Invoice,
          entityId: id,
          metadata: {
            ...statusChange(invoice, updated),
            paymentId: payment.id,
          },
        },
      ]);

      return updated;
    });

    await this.openCheckouts.closeFor(tenantId, id);
    await this.subscriptionRecovery.recoverIfSettled(updated.subscriptionId);

    return updated;
  }

  /** Cancels an unpaid invoice with a credit note of its whole amount. */
  async markAsVoid(id: number): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();

    const voided = await this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, id);

      if (invoice.status !== InvoiceStatus.ISSUED) {
        throw new BadRequestException('Only issued invoices can be voided');
      }

      assertNothingPaid(invoice);
      await this.creditNotes.creditInFull(tx, invoice, VOID_REASON);

      return this.findInvoiceOrThrow(id, tenantId, tx);
    });
    await this.openCheckouts.closeFor(tenantId, id);

    return voided;
  }

  /** The decision of an admin on an invoice issued for a suspended period. */
  async resolveRegularization(
    id: number,
    { resolution, note }: ResolveRegularizationDto,
  ): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, id);
      const resolved = await this.regularization.resolvePending(
        tx,
        invoice,
        resolution,
        note,
      );

      if (!resolved) {
        throw new ConflictException(
          'This invoice has no regularization waiting for a decision',
        );
      }

      if (resolution === RegularizationResolution.VOIDED) {
        if (!PAYABLE_STATUSES.includes(invoice.status)) {
          throw new ConflictException('Only an unpaid invoice can be voided');
        }

        assertNothingPaid(invoice);
        await this.creditNotes.creditInFull(tx, invoice, note || VOID_REASON);
      }

      if (
        resolution === RegularizationResolution.HANDLED_EXTERNALLY &&
        invoice.status !== InvoiceStatus.PAID
      ) {
        throw new BadRequestException(
          'Only a paid invoice can be refunded or credited outside RevenueOps',
        );
      }

      return this.findInvoiceOrThrow(id, tenantId, tx);
    });
  }

  async markAsOverdue(id: number): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, id);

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

      const updated = await tx.invoice.update({
        where: { id, tenantId },
        data: { status: InvoiceStatus.OVERDUE },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.InvoiceMarkedOverdue,
          entityType: AuditLogEntityType.Invoice,
          entityId: id,
          metadata: statusChange(invoice, updated),
        },
      ]);

      return updated;
    });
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
        // A direct debit takes several days: the customer did pay.
        onlinePayments: { none: { status: 'PROCESSING' } },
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

  private async recordCreation(
    tx: Prisma.TransactionClient,
    created: Invoice,
  ): Promise<void> {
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
          amountTax: created.amountTax,
          currency: created.currency,
          periodStart: created.periodStart.toISOString(),
          periodEnd: created.periodEnd.toISOString(),
        },
      },
    ]);
  }

  /** The numbers follow the dates, as the tax rules require. */
  private async assertChronological(
    tx: Prisma.TransactionClient,
    issuedAt: Date,
  ): Promise<void> {
    const last = await tx.invoice.findFirst({
      where: { tenantId: this.tenantContext.getTenantId() },
      orderBy: { id: 'desc' },
      select: { issuedAt: true },
    });

    if (last && issuedAt < startOfUtcDay(last.issuedAt)) {
      throw new ConflictException(
        `The last invoice is dated ${last.issuedAt.toISOString()}: the next one cannot be older`,
      );
    }

    if (startOfUtcDay(issuedAt) > new Date()) {
      throw new BadRequestException('An invoice cannot be dated in the future');
    }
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

/** An amount without lines is a total, which says nothing about the VAT. */
function linesOf(
  dto: CreateInvoiceDto,
  vatRegime: VatRegime | null,
  describe: () => string,
): InvoiceLineInput[] {
  if (dto.lines) {
    if (dto.amountDue !== undefined) {
      throw new BadRequestException('Send either lines or amountDue');
    }

    assertLines(dto.lines, vatRegime);

    return dto.lines;
  }

  if (dto.amountDue === undefined) {
    throw new BadRequestException('An invoice needs at least one line');
  }

  if (vatRegime === VatRegime.STANDARD) {
    throw new BadRequestException(
      'Send lines instead of amountDue, to compute the VAT',
    );
  }

  return [{ description: describe(), quantity: 1, unitAmount: dto.amountDue }];
}

function assertNothingPaid(invoice: Invoice): void {
  if (invoice.amountPaid > 0) {
    throw new ConflictException(
      'An invoice with a recorded payment cannot be voided',
    );
  }
}

function statusChange(before: Invoice, after: Invoice) {
  return {
    invoiceNumber: after.invoiceNumber,
    statusBefore: before.status,
    statusAfter: after.status,
    dueAt: after.dueAt.toISOString(),
    amountDue: after.amountDue,
    amountPaid: after.amountPaid,
    currency: after.currency,
  };
}

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}
