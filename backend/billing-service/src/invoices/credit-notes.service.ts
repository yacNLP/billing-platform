import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  CreditNote,
  Invoice,
  InvoiceStatus,
  Prisma,
  RegularizationResolution,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { OpenCheckoutsService } from '../stripe/open-checkouts.service';
import { SubscriptionRecoveryService } from '../subscriptions/subscription-recovery.service';
import { nextCreditNoteNumber } from './credit-note-number';
import {
  CreateCreditNoteDto,
  PreviewCreditNoteDto,
} from './dto/create-credit-note.dto';
import { InvoiceRegularizationService } from './invoice-regularization.service';
import {
  assertRemainingAfter,
  lockInvoice,
  remainingAmount,
  settleInvoice,
} from './invoice-settlement';
import { DocumentSnapshot, getDocumentContext } from './invoice-snapshot';
import { creditTotals, InvoiceTotals } from './invoice-tax';

type CreditedLine = {
  invoiceLineId: number | null;
  description: string;
  amount: number;
  vatRate: number | null;
};

type Credit = { lines: CreditedLine[]; totals: InvoiceTotals };

export type CreditNotePreview = InvoiceTotals & { remainingAfter: number };

/**
 * Corrects an issued invoice, which never changes itself. A credit note reduces
 * what the customer owes; the money already received is given back by a refund.
 */
@Injectable()
export class CreditNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly regularization: InvoiceRegularizationService,
    private readonly subscriptionRecovery: SubscriptionRecoveryService,
    private readonly openCheckouts: OpenCheckoutsService,
  ) {}

  async preview(
    invoiceId: number,
    dto: PreviewCreditNoteDto,
  ): Promise<CreditNotePreview> {
    return this.prisma.$transaction(async (tx) => {
      const tenantId = this.tenantContext.getTenantId();
      const invoice = await lockInvoice(tx, tenantId, invoiceId);
      const { totals } = await this.computeCredit(tx, invoice, dto);

      return {
        ...totals,
        remainingAfter: remainingAmount(invoice) - totals.amount,
      };
    });
  }

  async create(
    invoiceId: number,
    dto: CreateCreditNoteDto,
  ): Promise<CreditNote> {
    const tenantId = this.tenantContext.getTenantId();
    const { creditNote, subscriptionId } = await this.prisma.$transaction(
      async (tx) => {
        const invoice = await lockInvoice(tx, tenantId, invoiceId);
        const credit = await this.computeCredit(tx, invoice, dto);

        // Sending twice a full credit fails by itself: nothing is left.
        if (dto.lines || dto.amount || dto.remainingAfter !== undefined) {
          assertRemainingAfter(
            invoice,
            { credited: credit.totals.amount },
            dto.remainingAfter,
          );
        }

        return {
          creditNote: await this.issue(tx, invoice, credit, dto.reason),
          subscriptionId: invoice.subscriptionId,
        };
      },
    );

    await this.openCheckouts.closeFor(tenantId, invoiceId);
    await this.subscriptionRecovery.recoverIfSettled(subscriptionId);

    return creditNote;
  }

  /** Credits all that is left of a locked invoice. */
  async creditInFull(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
    reason: string,
  ): Promise<CreditNote> {
    return this.issue(
      tx,
      invoice,
      await this.computeCredit(tx, invoice, {}),
      reason,
    );
  }

  private async issue(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
    { lines, totals }: Credit,
    reason: string,
  ): Promise<CreditNote> {
    const { tenantId } = invoice;
    const issuedAt = new Date();
    const snapshot =
      (invoice.snapshot as DocumentSnapshot | null) ??
      (await getDocumentContext(tx, tenantId, invoice.customerId)).snapshot;
    const creditNote = await tx.creditNote.create({
      data: {
        tenantId,
        invoiceId: invoice.id,
        creditNoteNumber: await nextCreditNoteNumber(tx, tenantId),
        reason,
        currency: invoice.currency,
        amount: totals.amount,
        amountExclTax: totals.amountExclTax,
        amountTax: totals.amountTax,
        issuedAt,
        snapshot,
        lines: {
          create: lines.map((line, index) => ({
            ...line,
            tenantId,
            position: index + 1,
          })),
        },
      },
    });
    const updated = await settleInvoice(
      tx,
      invoice,
      { credited: totals.amount },
      issuedAt,
    );
    const invoiceData = {
      invoiceNumber: invoice.invoiceNumber,
      statusBefore: invoice.status,
      statusAfter: updated.status,
      currency: invoice.currency,
    };

    await this.auditLogs.recordIn(tx, [
      {
        action: AuditLogAction.CreditNoteCreated,
        entityType: AuditLogEntityType.CreditNote,
        entityId: creditNote.id,
        metadata: {
          ...invoiceData,
          invoiceId: invoice.id,
          creditNoteNumber: creditNote.creditNoteNumber,
          amount: creditNote.amount,
          reason,
        },
      },
      ...(updated.status === InvoiceStatus.VOID
        ? [
            {
              action: AuditLogAction.InvoiceVoided,
              entityType: AuditLogEntityType.Invoice,
              entityId: invoice.id,
              metadata: {
                ...invoiceData,
                creditNoteNumber: creditNote.creditNoteNumber,
                amountDue: invoice.amountDue,
                amountPaid: updated.amountPaid,
                dueAt: invoice.dueAt.toISOString(),
              },
            },
          ]
        : []),
    ]);

    // Voiding is one of the decisions that a regularization waits for.
    if (updated.amountCredited === updated.amountDue) {
      await this.regularization.resolvePending(
        tx,
        invoice,
        RegularizationResolution.VOIDED,
        reason,
      );
    }

    return creditNote;
  }

  private async computeCredit(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
    dto: PreviewCreditNoteDto,
  ): Promise<Credit> {
    if (invoice.amountCredited >= invoice.amountDue) {
      throw new ConflictException('This invoice is already credited in full');
    }

    // Voided before the credit notes existed.
    if (invoice.status === InvoiceStatus.VOID) {
      throw new ConflictException('This invoice is void');
    }

    const [lines, creditedLines] = [
      await tx.invoiceLine.findMany({
        where: { tenantId: invoice.tenantId, invoiceId: invoice.id },
        orderBy: { position: 'asc' },
      }),
      await tx.creditNoteLine.findMany({
        where: {
          tenantId: invoice.tenantId,
          creditNote: { invoiceId: invoice.id },
        },
      }),
    ];

    if (lines.length === 0) {
      return this.creditWithoutLines(invoice, dto);
    }

    if (dto.amount !== undefined) {
      throw new BadRequestException(
        'Choose the lines to credit instead of an amount',
      );
    }

    const left = new Map(
      lines.map((line) => [
        line.id,
        creditedLines
          .filter(({ invoiceLineId }) => invoiceLineId === line.id)
          .reduce((amount, credited) => amount - credited.amount, line.amount),
      ]),
    );
    const requested = new Map(
      dto.lines?.map(({ invoiceLineId, amount }) => [invoiceLineId, amount]) ??
        left,
    );

    if (dto.lines && requested.size !== dto.lines.length) {
      throw new BadRequestException('A line is credited twice');
    }

    for (const [id, amount] of requested) {
      const maximum = left.get(id);

      if (maximum === undefined) {
        throw new BadRequestException('A line does not belong to the invoice');
      }

      if (amount > maximum) {
        throw new ConflictException(
          'A line cannot be credited beyond what is left of it',
        );
      }
    }

    const credited = lines.flatMap(({ id, description, vatRate }) => {
      const amount = requested.get(id) ?? 0;
      return amount > 0
        ? [{ invoiceLineId: id, description, vatRate, amount }]
        : [];
    });

    return { lines: credited, totals: creditTotals(creditedLines, credited) };
  }

  private creditWithoutLines(
    invoice: Invoice,
    dto: PreviewCreditNoteDto,
  ): Credit {
    if (dto.lines) {
      throw new BadRequestException('This invoice has no lines');
    }

    const left = invoice.amountDue - invoice.amountCredited;
    const amount = dto.amount ?? left;

    if (amount > left) {
      throw new ConflictException(
        'An invoice cannot be credited beyond its total',
      );
    }

    const lines = [
      {
        invoiceLineId: null,
        description: invoice.invoiceNumber,
        amount,
        vatRate: null,
      },
    ];

    return { lines, totals: creditTotals([], lines) };
  }
}
