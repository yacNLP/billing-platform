import { Readable } from 'node:stream';
import {
  HttpException,
  HttpStatus,
  Injectable,
  StreamableFile,
} from '@nestjs/common';
import { ZipFile } from 'yazl';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { toLocale } from '../email/email-template';
import { InvoicePdfService } from '../invoices/invoice-pdf.service';
import { PrismaService } from '../prisma.service';
import { CsvExportsService } from './csv-exports.service';
import { readInBatches } from '../common/read-in-batches';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PER_DAY = 10;
const CONTENT = 'workspace';

/**
 * Everything that a company has in RevenueOps, to leave with it: the tables in
 * JSON, the main ones in CSV too, the PDF of its invoices and credit notes, and
 * the electronic versions that it sent.
 * Without passwords, tokens, nor the content of the emails.
 */
@Injectable()
export class WorkspaceArchiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly csvExports: CsvExportsService,
    private readonly invoicePdfs: InvoicePdfService,
  ) {}

  async create(): Promise<StreamableFile> {
    const tenantId = this.tenantContext.getTenantId();
    await this.assertWithinLimit(tenantId);
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: this.tenantContext.getActorUserId() },
      select: { locale: true },
    });
    const locale = toLocale(user.locale);
    await this.auditLogs.record({
      action: AuditLogAction.WorkspaceDataExported,
      entityType: AuditLogEntityType.Workspace,
      metadata: { content: CONTENT },
    });

    const zip = new ZipFile();
    // Each entry is read when its turn comes, at the speed of the download.
    const add = (path: string, read: () => AsyncIterable<string | Buffer>) =>
      zip.addReadStreamLazy(path, (callback) =>
        callback(null, Readable.from(read(), { objectMode: false })),
      );

    for (const table of ['customers', 'invoices', 'payments'] as const) {
      add(`csv/${table}.csv`, () => this.csvExports.lines(table, locale));
    }

    for (const [name, read] of Object.entries(this.tables(tenantId))) {
      add(`json/${name}.json`, () => toJson(read()));
    }

    const [invoices, creditNotes] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { tenantId },
        orderBy: { id: 'asc' },
        select: { id: true, invoiceNumber: true },
      }),
      this.prisma.creditNote.findMany({
        where: { tenantId },
        orderBy: { id: 'asc' },
        select: { id: true, invoiceId: true, creditNoteNumber: true },
      }),
    ]);

    for (const { id, invoiceNumber } of invoices) {
      add(`invoices/${toFileName(invoiceNumber)}.pdf`, () =>
        once(
          async () => (await this.invoicePdfs.generateInvoicePdf(id)).buffer,
        ),
      );
    }

    for (const { id, invoiceId, creditNoteNumber } of creditNotes) {
      add(`credit-notes/${toFileName(creditNoteNumber)}.pdf`, () =>
        once(
          async () =>
            (await this.invoicePdfs.generateCreditNotePdf(invoiceId, id))
              .buffer,
        ),
      );
    }

    const settings = await this.prisma.tenantSettings.findUnique({
      where: { tenantId },
      select: { logo: { select: { content: true, contentType: true } } },
    });

    if (settings?.logo) {
      const { content, contentType } = settings.logo;
      add(`logo.${contentType === 'image/png' ? 'png' : 'jpg'}`, () =>
        once(() => Promise.resolve(Buffer.from(content))),
      );
    }

    const sentFiles = await this.prisma.eInvoiceFlow.findMany({
      where: { tenantId, kind: 'DOCUMENT', sentAt: { not: null } },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        eInvoice: {
          select: {
            invoice: { select: { invoiceNumber: true } },
            creditNote: { select: { creditNoteNumber: true } },
          },
        },
      },
    });

    for (const { id, eInvoice } of sentFiles) {
      const number =
        eInvoice.invoice?.invoiceNumber ??
        eInvoice.creditNote?.creditNoteNumber ??
        '';
      add(`electronic-invoices/${toFileName(number)}-${id}.xml`, () =>
        once(async () => {
          const { content } = await this.prisma.eInvoiceFlow.findUniqueOrThrow({
            where: { id },
            select: { content: true },
          });
          return Buffer.from(content);
        }),
      );
    }

    zip.end();
    const day = new Date().toISOString().slice(0, 10);

    return new StreamableFile(zip.outputStream as Readable, {
      type: 'application/zip',
      disposition: `attachment; filename="revenueops-${day}.zip"`,
    });
  }

  private tables(
    tenantId: number,
  ): Record<string, () => AsyncIterable<unknown>> {
    const { prisma } = this;
    const page = (id: number, take: number) => ({
      where: { tenantId, id: { gt: id } },
      orderBy: { id: 'asc' as const },
      take,
    });
    const read =
      <T extends { id: number }>(
        find: (args: ReturnType<typeof page>) => Promise<T[]>,
      ) =>
      () =>
        readInBatches((id, take) => find(page(id, take)));

    return {
      settings: () =>
        once(() =>
          prisma.tenantSettings.findUniqueOrThrow({ where: { tenantId } }),
        ),
      members: read((args) =>
        prisma.membership.findMany({
          ...args,
          select: {
            id: true,
            role: true,
            extraPermissions: true,
            isOwner: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                email: true,
                name: true,
                locale: true,
                emailVerifiedAt: true,
              },
            },
          },
        }),
      ),
      customers: read((args) => prisma.customer.findMany(args)),
      products: read((args) => prisma.product.findMany(args)),
      plans: read((args) => prisma.plan.findMany(args)),
      subscriptions: read((args) => prisma.subscription.findMany(args)),
      'subscription-changes': read((args) =>
        prisma.subscriptionChange.findMany(args),
      ),
      'accounting-settings': read((args) =>
        prisma.accountingSettings.findMany(args),
      ),
      'accounting-exports': read((args) =>
        prisma.accountingExport.findMany({
          ...args,
          // The files stay available on their own, and JSON has no BigInt.
          omit: { content: true, total: true },
        }),
      ),
      discounts: read((args) => prisma.subscriptionDiscount.findMany(args)),
      suspensions: read((args) =>
        prisma.subscriptionSuspension.findMany({
          ...args,
          include: { regularizations: true },
        }),
      ),
      invoices: read((args) =>
        prisma.invoice.findMany({ ...args, include: { lines: true } }),
      ),
      'invoice-drafts': read((args) => prisma.invoiceDraft.findMany(args)),
      'credit-notes': read((args) =>
        prisma.creditNote.findMany({ ...args, include: { lines: true } }),
      ),
      payments: read((args) => prisma.payment.findMany(args)),
      refunds: read((args) => prisma.refund.findMany(args)),
      'online-payments': read((args) => prisma.onlinePayment.findMany(args)),
      disputes: read((args) => prisma.paymentDispute.findMany(args)),
      'automatic-payments': read((args) =>
        prisma.stripeCustomer.findMany(args),
      ),
      'electronic-invoices': read((args) =>
        prisma.eInvoice.findMany({
          ...args,
          include: {
            events: true,
            // Their files are in the archive, next to it.
            flows: { omit: { content: true } },
          },
        }),
      ),
      'mrr-history': read((args) => prisma.mrrSnapshot.findMany(args)),
      'terms-acceptances': read((args) =>
        prisma.termsAcceptance.findMany(args),
      ),
      'email-wordings': read((args) => prisma.emailWording.findMany(args)),
      emails: read((args) =>
        prisma.emailMessage.findMany({
          ...args,
          select: {
            id: true,
            kind: true,
            recipient: true,
            subject: true,
            status: true,
            lastError: true,
            invoiceId: true,
            createdAt: true,
            sentAt: true,
          },
        }),
      ),
      'audit-log': read((args) => prisma.auditLog.findMany(args)),
    };
  }

  /** The archive reads the whole company: it is not for a loop. */
  private async assertWithinLimit(tenantId: number): Promise<void> {
    const recent = await this.prisma.auditLog.count({
      where: {
        tenantId,
        action: AuditLogAction.WorkspaceDataExported,
        createdAt: { gt: new Date(Date.now() - DAY_MS) },
        metadata: { path: ['content'], equals: CONTENT },
      },
    });

    if (recent >= MAX_PER_DAY) {
      throw new HttpException(
        `A workspace can be exported ${MAX_PER_DAY} times in 24 hours`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

async function* once<T>(read: () => Promise<T>): AsyncGenerator<T> {
  yield await read();
}

async function* toJson(rows: AsyncIterable<unknown>): AsyncGenerator<string> {
  let separator = '[\n';

  for await (const row of rows) {
    yield `${separator}${JSON.stringify(row)}`;
    separator = ',\n';
  }

  yield separator === '[\n' ? '[]\n' : '\n]\n';
}

function toFileName(number: string): string {
  return number.replace(/[^\w-]/g, '_');
}
