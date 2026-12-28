import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Invoice, InvoiceDraft, Prisma } from '@prisma/client';
import { CUSTOMER_SUMMARY } from '../common/linked-entities';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { startOfDay } from '../subscriptions/billing-period';
import type { InvoiceLineDto } from './dto/create-invoice.dto';
import type {
  InvoiceDraftDto,
  UpdateInvoiceDraftDto,
} from './dto/invoice-draft.dto';
import { renderDocument } from './document-pdf';
import { assertLines } from './invoice-lines';
import { InvoicesService } from './invoices.service';
import type { GeneratedInvoicePdf } from './invoice-pdf.service';
import { getDocumentContext, taxContextOf } from './invoice-snapshot';
import { type InvoiceTotals, totalsOf } from './invoice-tax';
import { lastDayOf, priceLines } from './issue-invoice';
import { readLogo } from './issued-documents';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DRAFTS = 500;
const DRAFT_LINKS = {
  customer: CUSTOMER_SUMMARY,
} satisfies Prisma.InvoiceDraftInclude;

type DraftWithLinks = Prisma.InvoiceDraftGetPayload<{
  include: typeof DRAFT_LINKS;
}>;

export type InvoiceDraftView = Omit<DraftWithLinks, 'lines'> & {
  lines: InvoiceLineDto[];
  totals: Omit<InvoiceTotals, 'groups'>;
};

/**
 * The one-off invoices being prepared. A draft has no number and no legal value.
 * It becomes an invoice through the same engine as the subscriptions.
 */
@Injectable()
export class InvoiceDraftsService {
  private readonly logger = new Logger(InvoiceDraftsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly invoices: InvoicesService,
  ) {}

  async findAll(): Promise<InvoiceDraftView[]> {
    const tenantId = this.tenantContext.getTenantId();
    const [settings, drafts] = await Promise.all([
      this.prisma.tenantSettings.findUnique({ where: { tenantId } }),
      this.prisma.invoiceDraft.findMany({
        where: { tenantId },
        orderBy: { id: 'desc' },
        take: MAX_DRAFTS,
        include: {
          customer: {
            select: { ...CUSTOMER_SUMMARY.select, vatTreatment: true },
          },
        },
      }),
    ]);

    return drafts.map(({ customer: { vatTreatment, ...customer }, ...draft }) =>
      toView({ ...draft, customer }, taxContextOf(settings, { vatTreatment })),
    );
  }

  async findOne(id: number): Promise<InvoiceDraftView> {
    const draft = await this.findOrThrow(this.prisma, id);
    const { tax } = await getDocumentContext(
      this.prisma,
      draft.tenantId,
      draft.customerId,
    );

    return toView(draft, tax);
  }

  async create(dto: InvoiceDraftDto): Promise<InvoiceDraftView> {
    const tenantId = this.tenantContext.getTenantId();
    const data = await this.toData(dto);
    const draft = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);

      if (
        (await tx.invoiceDraft.count({ where: { tenantId } })) >= MAX_DRAFTS
      ) {
        throw new ConflictException(
          `Issue or delete drafts first: a company keeps at most ${MAX_DRAFTS}`,
        );
      }

      return tx.invoiceDraft.create({ data: { ...data, tenantId } });
    });

    return this.findOne(draft.id);
  }

  async update(
    id: number,
    { version, ...dto }: UpdateInvoiceDraftDto,
  ): Promise<InvoiceDraftView> {
    const { tenantId } = await this.findOrThrow(this.prisma, id);
    const { count } = await this.prisma.invoiceDraft.updateMany({
      where: { id, tenantId, version },
      data: { ...(await this.toData(dto)), version: { increment: 1 } },
    });
    assertUnchanged(count);

    return this.findOne(id);
  }

  async remove(id: number, version: number): Promise<void> {
    const { tenantId } = await this.findOrThrow(this.prisma, id);
    const { count } = await this.prisma.invoiceDraft.deleteMany({
      where: { id, tenantId, version },
    });
    assertUnchanged(count);
  }

  /** The PDF as it would be issued now, marked as provisional on each page. */
  async preview(id: number): Promise<GeneratedInvoicePdf> {
    const draft = await this.findOrThrow(this.prisma, id);
    const { snapshot, tax } = await getDocumentContext(
      this.prisma,
      draft.tenantId,
      draft.customerId,
    );
    const inputs = linesOf(draft);
    assertLines(inputs, tax.vatRegime);
    const lines = priceLines(tax, inputs);
    const period = periodOf(draft);

    return {
      buffer: await renderDocument({
        kind: 'invoice',
        stamp: 'DRAFT',
        isOneOff: true,
        number: snapshot.locale === 'fr' ? `Brouillon ${id}` : `Draft ${id}`,
        issuedAt: draft.issuedOn ?? new Date(),
        dueAt: draft.dueOn,
        periodStart: period.periodStart,
        periodLastDay: lastDayOf(period),
        currency: draft.currency,
        snapshot: { ...snapshot, terms: draft.terms },
        logo: await readLogo(this.prisma, draft.tenantId, snapshot),
        lines,
        totals: totalsOf(lines),
      }),
      filename: `draft-${id}.pdf`,
    };
  }

  /**
   * Gives its number to a draft, which disappears in the same transaction: two
   * clicks issue one invoice, and a refusal keeps the draft as it was.
   */
  async issue(id: number, version: number): Promise<Invoice> {
    const tenantId = this.tenantContext.getTenantId();
    const invoice = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const draft = await this.findOrThrow(tx, id);
      const { count } = await tx.invoiceDraft.deleteMany({
        where: { id, tenantId, version },
      });
      assertUnchanged(count);
      const today = startOfDay(new Date());

      return this.invoices.issueOneOff(tx, {
        customerId: draft.customerId,
        currency: draft.currency,
        ...periodOf(draft),
        // Today keeps its time, as for the other invoices.
        issuedAt:
          draft.issuedOn && draft.issuedOn.getTime() !== today.getTime()
            ? draft.issuedOn
            : new Date(),
        dueAt: draft.dueOn,
        terms: draft.terms,
        lines: linesOf(draft),
      });
    });
    this.logger.log(
      `issued one-off invoice id=${invoice.id} invoiceNumber=${invoice.invoiceNumber} tenantId=${tenantId}`,
    );

    return invoice;
  }

  private async toData(dto: InvoiceDraftDto) {
    const tenantId = this.tenantContext.getTenantId();
    const [customer, settings] = await Promise.all([
      this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenantId },
        select: { anonymizedAt: true },
      }),
      this.prisma.tenantSettings.findUnique({ where: { tenantId } }),
    ]);

    if (!customer || customer.anonymizedAt) {
      throw new BadRequestException('Invalid customerId');
    }

    if (dto.lines.length > 0) {
      assertLines(dto.lines, settings?.vatRegime ?? null);
    }

    const serviceStart = startOfDay(new Date(dto.serviceStart));
    const serviceEnd = startOfDay(new Date(dto.serviceEnd ?? serviceStart));
    const issuedOn = dto.issuedOn ? startOfDay(new Date(dto.issuedOn)) : null;
    const dueOn = startOfDay(new Date(dto.dueOn));

    if (serviceEnd < serviceStart) {
      throw new BadRequestException('The service ends before it starts');
    }

    if (issuedOn && dueOn < issuedOn) {
      throw new BadRequestException(
        'dueAt must be greater than or equal to issuedAt',
      );
    }

    return {
      customerId: dto.customerId,
      currency: settings?.defaultCurrency ?? 'EUR',
      lines: dto.lines.map((line) => ({ ...line })),
      serviceStart,
      serviceEnd,
      issuedOn,
      dueOn,
      terms: dto.terms || null,
    };
  }

  private async findOrThrow(
    client: Prisma.TransactionClient,
    id: number,
  ): Promise<DraftWithLinks> {
    const draft = await client.invoiceDraft.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
      include: DRAFT_LINKS,
    });

    if (!draft) {
      throw new NotFoundException(`Draft with id=${id} not found`);
    }

    return draft;
  }
}

/** The end of a period is the first moment after it. */
function periodOf({ serviceStart, serviceEnd }: InvoiceDraft) {
  return {
    periodStart: serviceStart,
    periodEnd: new Date(serviceEnd.getTime() + DAY_MS),
  };
}

const linesOf = ({ lines }: Pick<InvoiceDraft, 'lines'>) =>
  lines as unknown as InvoiceLineDto[];

function toView(
  draft: DraftWithLinks,
  tax: ReturnType<typeof taxContextOf>,
): InvoiceDraftView {
  const lines = linesOf(draft);
  const { amount, amountExclTax, amountTax } = totalsOf(priceLines(tax, lines));

  return { ...draft, lines, totals: { amount, amountExclTax, amountTax } };
}

function assertUnchanged(count: number): void {
  if (count === 0) {
    throw new ConflictException(
      'This draft changed in the meantime: open it again',
    );
  }
}
