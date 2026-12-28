import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { NumberedDocument, NumberingSeries, Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { assertConfirmed, confirmationOf } from '../common/confirmation';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { PreviewNumberingDto, UpdateNumberingDto } from './dto/numbering.dto';
import {
  assertFormat,
  defaultFormat,
  formatNumber,
  isAmbiguous,
  NumberFormat,
} from './number-format';

type Series = NumberFormat & {
  id: number | null;
  kind: NumberedDocument;
  firstNumber: number;
  year: number | null;
  lastNumber: number;
  lastIssuedAt: Date | null;
  reason: string | null;
  createdAt: Date;
};

export type CurrentNumbering = NumberFormat & {
  isDefault: boolean;
  /** It already numbered a document: only another series can replace it. */
  isUsed: boolean;
  lastNumber: string | null;
  nextNumber: string;
};

export type Numbering = {
  invoices: CurrentNumbering;
  creditNotes: CurrentNumbering;
  /** The latest first. */
  history: {
    kind: NumberedDocument;
    firstNumber: string;
    lastNumber: string | null;
    reason: string | null;
    startedAt: Date;
    isCurrent: boolean;
  }[];
};

export type NumberingPreview = {
  nextNumbers: string[];
  /** The first one of the next year, when the numbers start again. */
  nextYearNumber: string | null;
  /** The last one of the series that ends, when it numbered something. */
  lastNumber: string | null;
  needsReason: boolean;
  confirmation: string;
};

/** How a company numbers its invoices and credit notes: docs/invoicing.md. */
@Injectable()
export class NumberingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  find(): Promise<Numbering> {
    return this.prisma.$transaction((tx) => this.read(tx));
  }

  preview(dto: PreviewNumberingDto): Promise<NumberingPreview> {
    return this.prisma.$transaction(
      async (tx) => (await this.check(tx, dto)).preview,
    );
  }

  update(dto: UpdateNumberingDto): Promise<Numbering> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const { current, preview } = await this.check(tx, dto);
      assertConfirmed(preview.confirmation, dto.confirmation);

      if (preview.needsReason && !dto.reason) {
        throw new BadRequestException(
          'Say why the numbering changes: it is kept with the history',
        );
      }

      // What the default numbers were, for the history.
      if (current.id === null && current.lastIssuedAt) {
        await tx.numberingSeries.create({
          data: { ...current, id: undefined, tenantId },
        });
      }

      const { kind, prefix, hasYear, digits, startNumber } = dto;
      const created = await tx.numberingSeries.create({
        data: {
          tenantId,
          kind,
          prefix,
          hasYear,
          digits,
          firstNumber: startNumber,
          lastNumber: startNumber - 1,
          year: hasYear ? currentYear() : null,
          reason: dto.reason || null,
        },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.NumberingChanged,
          entityType: AuditLogEntityType.NumberingSeries,
          entityId: created.id,
          metadata: {
            kind,
            before: {
              prefix: current.prefix,
              hasYear: current.hasYear,
              digits: current.digits,
              lastNumber: lastNumberOf(current),
            },
            after: {
              prefix,
              hasYear,
              digits,
              nextNumber: preview.nextNumbers[0],
            },
            reason: created.reason,
          },
        },
      ]);

      return this.read(tx);
    });
  }

  private async read(tx: Prisma.TransactionClient): Promise<Numbering> {
    const { series, currentOf } = await this.readSeries(tx);
    const toCurrent = (kind: NumberedDocument): CurrentNumbering => {
      const current = currentOf(kind);
      const { prefix, hasYear, digits } = current;

      return {
        prefix,
        hasYear,
        digits,
        isDefault: current.id === null,
        isUsed: current.lastIssuedAt !== null,
        lastNumber: lastNumberOf(current),
        nextNumber: nextNumbersOf(current, 1)[0],
      };
    };

    return {
      invoices: toCurrent(NumberedDocument.INVOICE),
      creditNotes: toCurrent(NumberedDocument.CREDIT_NOTE),
      history: series
        .map((one) => ({
          kind: one.kind,
          firstNumber: formatNumber(one, firstYearOf(one), one.firstNumber),
          lastNumber: lastNumberOf(one),
          reason: one.reason,
          startedAt: one.createdAt,
          isCurrent: one.id === currentOf(one.kind).id,
        }))
        .reverse(),
    };
  }

  /** Refuses a numbering that could repeat, skip back or confuse numbers. */
  private async check(
    tx: Prisma.TransactionClient,
    { kind, prefix, hasYear, digits, startNumber }: PreviewNumberingDto,
  ) {
    const tenantId = this.tenantContext.getTenantId();
    const format = { prefix, hasYear, digits };
    assertFormat(format, startNumber);
    const { series, currentOf } = await this.readSeries(tx);
    const current = currentOf(kind);
    const isUsed = current.lastIssuedAt !== null;
    const other =
      kind === NumberedDocument.INVOICE
        ? NumberedDocument.CREDIT_NOTE
        : NumberedDocument.INVOICE;
    // The default ones too: an older version of RevenueOps only knows them.
    const taken = [
      ...series.filter(({ lastIssuedAt }) => lastIssuedAt),
      currentOf(other),
      defaultFormat(tenantId, NumberedDocument.INVOICE),
      defaultFormat(tenantId, NumberedDocument.CREDIT_NOTE),
    ];

    if (
      taken.some((one) => isAmbiguous(one, format)) ||
      (await this.isInDocuments(tx, prefix))
    ) {
      throw new ConflictException(
        'This prefix is already used by your invoices or credit notes, or too close to one of them: choose another one',
      );
    }

    const year = currentYear();
    const usedThisYear = series.filter(
      (one) => one.kind === kind && one.lastIssuedAt?.getUTCFullYear() === year,
    );
    const isDefaultUsedThisYear =
      current.id === null && current.lastIssuedAt?.getUTCFullYear() === year;

    if (usedThisYear.length + Number(isDefaultUsedThisYear) > 1) {
      throw new ConflictException(
        'The numbering already changed this year: the next change is possible next year',
      );
    }

    const next = {
      ...format,
      lastNumber: startNumber - 1,
      year: hasYear ? year : null,
    };
    const consequences = {
      nextNumbers: nextNumbersOf(next, 3),
      nextYearNumber: hasYear ? formatNumber(format, year + 1, 1) : null,
      lastNumber: isUsed ? lastNumberOf(current) : null,
      needsReason: isUsed,
    };

    return {
      current,
      preview: {
        ...consequences,
        // Not the last number: invoices can be issued while someone reads.
        confirmation: confirmationOf([
          tenantId,
          kind,
          current.id,
          isUsed,
          consequences.nextNumbers,
          consequences.nextYearNumber,
        ]),
      },
    };
  }

  /** Numbers that no series explains, such as those of an import. */
  private async isInDocuments(
    tx: Prisma.TransactionClient,
    prefix: string,
  ): Promise<boolean> {
    const tenantId = this.tenantContext.getTenantId();
    const startsWith = { startsWith: prefix, mode: 'insensitive' as const };

    return (
      (await tx.invoice.count({
        where: { tenantId, invoiceNumber: startsWith },
      })) > 0 ||
      (await tx.creditNote.count({
        where: { tenantId, creditNoteNumber: startsWith },
      })) > 0
    );
  }

  private async readSeries(tx: Prisma.TransactionClient) {
    const tenantId = this.tenantContext.getTenantId();
    const series = await tx.numberingSeries.findMany({
      where: { tenantId },
      orderBy: { id: 'asc' },
    });
    const defaults = new Map<NumberedDocument, Series>();

    for (const kind of Object.values(NumberedDocument)) {
      defaults.set(kind, await this.readDefault(tx, kind));
    }

    return {
      series,
      currentOf: (kind: NumberedDocument): Series | NumberingSeries =>
        series.filter((one) => one.kind === kind).at(-1) ??
        (defaults.get(kind) as Series),
    };
  }

  private async readDefault(
    tx: Prisma.TransactionClient,
    kind: NumberedDocument,
  ): Promise<Series> {
    const tenantId = this.tenantContext.getTenantId();
    const format = defaultFormat(tenantId, kind);
    const startsWith = { startsWith: format.prefix };
    const latest = { orderBy: { id: 'desc' as const } };
    const [number, issuedAt] =
      kind === NumberedDocument.INVOICE
        ? await tx.invoice
            .findFirst({
              where: { tenantId, invoiceNumber: startsWith },
              ...latest,
            })
            .then((last) => [last?.invoiceNumber, last?.issuedAt] as const)
        : await tx.creditNote
            .findFirst({
              where: { tenantId, creditNoteNumber: startsWith },
              ...latest,
            })
            .then((last) => [last?.creditNoteNumber, last?.issuedAt] as const);
    const { createdAt, lastInvoiceNumber, lastCreditNoteNumber } =
      await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const counter =
      kind === NumberedDocument.INVOICE
        ? lastInvoiceNumber
        : lastCreditNoteNumber;

    return {
      ...format,
      id: null,
      kind,
      firstNumber: 1,
      year: null,
      // An older version of RevenueOps does not move the counter.
      lastNumber: Math.max(
        counter,
        Number(number?.slice(format.prefix.length)) || 0,
      ),
      lastIssuedAt: issuedAt ?? null,
      reason: null,
      createdAt,
    };
  }
}

type Counted = NumberFormat & { lastNumber: number; year: number | null };

const currentYear = () => new Date().getUTCFullYear();

const firstYearOf = (one: Series | NumberingSeries) =>
  one.createdAt.getUTCFullYear();

function lastNumberOf(one: Series | NumberingSeries): string | null {
  return one.lastIssuedAt
    ? formatNumber(one, one.year ?? 0, one.lastNumber)
    : null;
}

/** As if they were issued today. */
function nextNumbersOf(one: Counted, count: number): string[] {
  const year = Math.max(currentYear(), one.year ?? 0);
  const last = one.year !== null && year > one.year ? 0 : one.lastNumber;

  return Array.from({ length: count }, (_, index) =>
    formatNumber(one, year, last + index + 1),
  );
}
