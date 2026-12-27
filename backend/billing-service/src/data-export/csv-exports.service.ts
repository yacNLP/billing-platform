import { Readable } from 'node:stream';
import { Injectable, StreamableFile } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CsvValue, CsvWriter } from '../common/csv';
import { TenantContext } from '../common/tenant/tenant.context';
import { Locale, toLocale } from '../email/email-template';
import { invoiceFilter } from '../invoices/invoice-filter';
import { remainingAmount } from '../invoices/invoice-settlement';
import { lastDayOf } from '../invoices/issue-invoice';
import { paymentFilter } from '../payments/payment-filter';
import { PrismaService } from '../prisma.service';
import type {
  ExportInvoicesQueryDto,
  ExportPaymentsQueryDto,
} from './dto/export-query.dto';
import { readInBatches } from '../common/read-in-batches';

const DAY_MS = 24 * 60 * 60 * 1000;
const FRENCH_COLUMNS = {
  customers:
    'Identifiant;Nom;Email;SIREN;N° TVA;Adresse;Complément;Code postal;Ville;Pays;Langue;Créé le',
  invoices:
    'Numéro;Statut;Client;Email;SIREN;N° TVA;Date d’émission;Échéance;Début de période;Fin de période;Devise;Total HT;TVA;Total TTC;Avoirs;Réglé;Reste à payer;Payée le',
  payments:
    'Identifiant;Date;Statut;Facture;Client;Email;Devise;Montant;Moyen;Référence;Annulé le;Motif d’annulation',
};
const ENGLISH_COLUMNS = {
  customers:
    'Id;Name;Email;SIREN;VAT number;Address;Address (line 2);Postal code;City;Country;Language;Created on',
  invoices:
    'Number;Status;Customer;Email;SIREN;VAT number;Issued on;Due on;Period start;Period end;Currency;Total excl. VAT;VAT;Total incl. VAT;Credit notes;Paid;Remaining;Paid on',
  payments:
    'Id;Date;Status;Invoice;Customer;Email;Currency;Amount;Method;Reference;Canceled on;Cancellation reason',
};

type Table = keyof typeof ENGLISH_COLUMNS;

const FILE_NAMES: Record<Locale, Record<Table, string>> = {
  fr: { customers: 'clients', invoices: 'factures', payments: 'paiements' },
  en: { customers: 'customers', invoices: 'invoices', payments: 'payments' },
};

/** Files for a spreadsheet, in the language of the user who asks for them. */
@Injectable()
export class CsvExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async exportCustomers(): Promise<StreamableFile> {
    return this.toFile('customers', this.customerRows());
  }

  async exportInvoices(query: ExportInvoicesQueryDto): Promise<StreamableFile> {
    return this.toFile('invoices', this.invoiceRows(query), query);
  }

  async exportPayments(query: ExportPaymentsQueryDto): Promise<StreamableFile> {
    return this.toFile('payments', this.paymentRows(query), query);
  }

  /** Also used by the archive of the workspace. */
  async *lines(table: Table, locale: Locale): AsyncGenerator<string> {
    const rows = {
      customers: () => this.customerRows(),
      invoices: () => this.invoiceRows({}),
      payments: () => this.paymentRows({}),
    }[table]();

    yield* this.write(table, rows, locale);
  }

  private async toFile(
    table: Table,
    rows: AsyncGenerator<CsvValue[]>,
    filters: object = {},
  ): Promise<StreamableFile> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: this.tenantContext.getActorUserId() },
      select: { locale: true },
    });
    const locale = toLocale(user.locale);
    await this.auditLogs.record({
      action: AuditLogAction.WorkspaceDataExported,
      entityType: AuditLogEntityType.Workspace,
      metadata: {
        content: table,
        // Not the search: it can be a name.
        filters: Object.keys(filters),
      },
    });
    const day = new Date().toISOString().slice(0, 10);

    return new StreamableFile(
      Readable.from(this.write(table, rows, locale), { objectMode: false }),
      {
        type: 'text/csv; charset=utf-8',
        disposition: `attachment; filename="${FILE_NAMES[locale][table]}-${day}.csv"`,
      },
    );
  }

  private async *write(
    table: Table,
    rows: AsyncGenerator<CsvValue[]>,
    locale: Locale,
  ): AsyncGenerator<string> {
    const csv = new CsvWriter(locale);
    const columns = locale === 'fr' ? FRENCH_COLUMNS : ENGLISH_COLUMNS;
    yield csv.header(columns[table].split(';'));

    for await (const row of rows) {
      yield csv.row(row);
    }
  }

  private async *customerRows(): AsyncGenerator<CsvValue[]> {
    const tenantId = this.tenantContext.getTenantId();

    for await (const customer of readInBatches((id, take) =>
      this.prisma.customer.findMany({
        where: { tenantId, id: { gt: id } },
        orderBy: { id: 'asc' },
        take,
      }),
    )) {
      yield [
        customer.id,
        customer.name,
        customer.email,
        customer.siren,
        customer.vatNumber,
        customer.addressLine1,
        customer.addressLine2,
        customer.postalCode,
        customer.city,
        customer.country,
        customer.locale,
        customer.createdAt,
      ];
    }
  }

  private async *invoiceRows({
    from,
    to,
    ...query
  }: ExportInvoicesQueryDto): AsyncGenerator<CsvValue[]> {
    const tenantId = this.tenantContext.getTenantId();
    const where: Prisma.InvoiceWhereInput = {
      ...invoiceFilter(tenantId, query),
      issuedAt: days(from, to),
    };

    for await (const invoice of readInBatches((id, take) =>
      this.prisma.invoice.findMany({
        where: { AND: [where, { id: { gt: id } }] },
        orderBy: { id: 'asc' },
        take,
        omit: { snapshot: true },
        include: {
          customer: {
            select: { name: true, email: true, siren: true, vatNumber: true },
          },
        },
      }),
    )) {
      const { customer, currency } = invoice;
      yield [
        invoice.invoiceNumber,
        invoice.status,
        customer.name,
        customer.email,
        customer.siren,
        customer.vatNumber,
        invoice.issuedAt,
        invoice.dueAt,
        invoice.periodStart,
        lastDayOf(invoice),
        currency,
        { amount: invoice.amountExclTax, currency },
        { amount: invoice.amountTax, currency },
        { amount: invoice.amountDue, currency },
        { amount: invoice.amountCredited, currency },
        { amount: invoice.amountPaid, currency },
        {
          // As in the list: nothing remains to pay on a void invoice.
          amount: invoice.status === 'VOID' ? 0 : remainingAmount(invoice),
          currency,
        },
        invoice.paidAt,
      ];
    }
  }

  private async *paymentRows({
    from,
    to,
    ...query
  }: ExportPaymentsQueryDto): AsyncGenerator<CsvValue[]> {
    const tenantId = this.tenantContext.getTenantId();
    const between = days(from, to);
    const where: Prisma.PaymentWhereInput = {
      AND: [
        paymentFilter(tenantId, query),
        // A payment that failed has no date of payment.
        between
          ? {
              OR: [{ paidAt: between }, { paidAt: null, createdAt: between }],
            }
          : {},
      ],
    };

    for await (const payment of readInBatches((id, take) =>
      this.prisma.payment.findMany({
        where: { AND: [where, { id: { gt: id } }] },
        orderBy: { id: 'asc' },
        take,
        include: {
          invoice: {
            select: {
              invoiceNumber: true,
              customer: { select: { name: true, email: true } },
            },
          },
        },
      }),
    )) {
      const { invoice, currency } = payment;
      yield [
        payment.id,
        payment.paidAt ?? payment.createdAt,
        payment.status,
        invoice.invoiceNumber,
        invoice.customer.name,
        invoice.customer.email,
        currency,
        { amount: payment.amount, currency },
        payment.provider,
        payment.providerReference,
        payment.canceledAt,
        payment.cancelReason,
      ];
    }
  }
}

/** Whole days in UTC, as in the exported dates. */
function days(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  const startOf = (day: string) =>
    new Date(new Date(day).toISOString().slice(0, 10));

  return from || to
    ? {
        ...(from ? { gte: startOf(from) } : {}),
        ...(to ? { lt: new Date(startOf(to).getTime() + DAY_MS) } : {}),
      }
    : undefined;
}
