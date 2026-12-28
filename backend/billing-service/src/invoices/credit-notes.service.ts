import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  CreditNote,
  InvoiceLine,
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

export type Credit = { lines: CreditedLine[]; totals: InvoiceTotals };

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

  /**
   * What an amount without VAT takes from the lines of a locked invoice, in
   * their order. Less than the amount when the invoice has no more to credit.
   */
  async computePart(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
    amount: number,
  ): Promise<Credit | null> {
    const { lines, creditedLines, left } = await this.readLines(tx, invoice);

    if (lines.length === 0) {
      const part = Math.min(amount, invoice.amountDue - invoice.amountCredited);
      return part > 0
        ? this.creditWithoutLines(invoice, { amount: part })
        : null;
    }

    let rest = amount;
    const parts = new Map(
      lines.map(({ id }) => {
        const part = Math.min(rest, left.get(id) ?? 0);
        rest -= part;
        return [id, part];
      }),
    );
    const credited = pickLines(lines, parts);

    return credited.length > 0
      ? { lines: credited, totals: creditTotals(creditedLines, credited) }
      : null;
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

  /** Issues a credit computed under the same lock. */
  async issue(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
    { lines, totals }: Credit,
    reason: string,
    subscriptionChangeId?: number,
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
        creditNoteNumber: await nextCreditNoteNumber(tx, tenantId, issuedAt),
        reason,
        subscriptionChangeId,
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

    const { lines, creditedLines, left } = await this.readLines(tx, invoice);

    if (lines.length === 0) {
      return this.creditWithoutLines(invoice, dto);
    }

    if (dto.amount !== undefined) {
      throw new BadRequestException(
        'Choose the lines to credit instead of an amount',
      );
    }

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

    const credited = pickLines(lines, requested);

    return { lines: credited, totals: creditTotals(creditedLines, credited) };
  }

  /** The lines of an invoice, and what is left to credit of each. */
  private async readLines(tx: Prisma.TransactionClient, invoice: Invoice) {
    const { id, tenantId } = invoice;
    const lines = await tx.invoiceLine.findMany({
      where: { tenantId, invoiceId: id },
      orderBy: { position: 'asc' },
    });
    const creditedLines = await tx.creditNoteLine.findMany({
      where: { tenantId, creditNote: { invoiceId: id } },
    });
    const left = new Map(
      lines.map((line) => [
        line.id,
        creditedLines
          .filter(({ invoiceLineId }) => invoiceLineId === line.id)
          .reduce((amount, credited) => amount - credited.amount, line.amount),
      ]),
    );

    return { lines, creditedLines, left };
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

/** The amounts to credit, by line. */
function pickLines(
  lines: InvoiceLine[],
  amounts: Map<number, number>,
): CreditedLine[] {
  return lines.flatMap(({ id, description, vatRate }) => {
    const amount = amounts.get(id) ?? 0;
    return amount > 0
      ? [{ invoiceLineId: id, description, vatRate, amount }]
      : [];
  });
}
