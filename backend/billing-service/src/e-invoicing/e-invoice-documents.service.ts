import { createHash, randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EInvoice,
  EInvoiceFlow,
  EInvoiceFlowKind,
  EInvoiceFlowStatus,
  InvoiceStatus,
  Prisma,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { readInBatches } from '../common/read-in-batches';
import type { PrintedDocument } from '../invoices/document-pdf';
import { lockInvoice } from '../invoices/invoice-settlement';
import { readCreditNote, readInvoice } from '../invoices/issued-documents';
import { PrismaService } from '../prisma.service';
import { isVatDueOnPayment, processingOf, renderCii, Routing } from './cii';
import { splitByRate, toldAmount, untoldMovements } from './collected-amounts';
import type { EInvoiceResponse } from './dto/e-invoicing-response.dto';
import { Reason, renderCollected } from './lifecycle';
import { MissingItem, missingItems, xmlNameOf } from './readiness';
import { routingOf } from './routing';
import { CANCELING, isInForce } from './statuses';

type Client = Prisma.TransactionClient;

export type DocumentRef = { kind: 'invoice' | 'creditNote'; id: number };

type Prepared = {
  document: PrintedDocument;
  missing: MissingItem[];
  /** Null when something is missing. */
  routing: Routing | null;
};

type WithFlows = EInvoice & { flows: EInvoiceFlow[] };

/** What the company says to the platform, and what is kept of it. */
@Injectable()
export class EInvoiceDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async find(ref: DocumentRef): Promise<EInvoiceResponse> {
    const tenantId = this.tenantContext.getTenantId();
    const { missing } = await this.prepare(this.prisma, ref);
    const [eInvoice, account] = await Promise.all([
      this.prisma.eInvoice.findFirst({
        where: { tenantId, ...columnOf(ref) },
        include: {
          flows: { orderBy: { id: 'asc' } },
          events: { orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] },
        },
      }),
      this.prisma.eInvoicingAccount.count({ where: { tenantId } }),
    ]);
    const sending = eInvoice && lastSending(eInvoice);

    return {
      missing,
      canSend:
        account > 0 &&
        missing.length === 0 &&
        (await this.whyNotSendable(this.prisma, ref, eInvoice)) === null,
      statusCode: eInvoice?.statusCode ?? null,
      statusAt: eInvoice?.statusAt ?? null,
      sending: sending
        ? {
            status: sending.status,
            sentAt: sending.sentAt,
            error: sending.error,
            nextAttemptAt:
              sending.status === EInvoiceFlowStatus.QUEUED
                ? sending.runAfter
                : null,
          }
        : null,
      events: (eInvoice?.events ?? []).map(
        ({ id, code, reasons, occurredAt }) => ({
          id,
          code,
          reasons: reasons as Reason[],
          occurredAt,
        }),
      ),
      payments: (eInvoice?.flows ?? [])
        .filter(({ kind }) => kind === EInvoiceFlowKind.PAYMENT)
        .map(({ id, kind, status, createdAt, error }) => ({
          id,
          kind,
          status,
          createdAt,
          error,
        })),
    };
  }

  /** As it was sent, or as it would be. */
  async getXml(ref: DocumentRef): Promise<{ filename: string; xml: Buffer }> {
    const tenantId = this.tenantContext.getTenantId();
    const { document, routing } = await this.prepare(this.prisma, ref);
    const eInvoice = await this.prisma.eInvoice.findFirst({
      where: { tenantId, ...columnOf(ref) },
      include: { flows: true },
    });
    const sent = eInvoice && lastSending(eInvoice);

    if (!sent && !routing) {
      throw incomplete();
    }

    return {
      filename: xmlNameOf(document.number),
      xml: Buffer.from(sent ? sent.content : renderCii(document, routing!)),
    };
  }

  /** Puts a document in the queue. Asking twice sends it once. */
  async queue(ref: DocumentRef): Promise<number> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      await lockInvoice(tx, tenantId, await this.invoiceIdOf(tx, ref));
      const existing = await tx.eInvoice.findFirst({
        where: { tenantId, ...columnOf(ref) },
        include: { flows: { orderBy: { id: 'asc' } } },
      });
      const last = existing && lastSending(existing);

      if (
        last &&
        last.status !== EInvoiceFlowStatus.FAILED &&
        !CANCELING.includes(existing.statusCode ?? 0)
      ) {
        return last.id;
      }

      const refusal = await this.whyNotSendable(tx, ref, existing);

      if (refusal) {
        throw new ConflictException(refusal);
      }

      const { document, routing } = await this.prepare(tx, ref);

      if (!routing) {
        throw incomplete();
      }

      const { id: eInvoiceId } =
        existing ??
        (await tx.eInvoice.create({ data: { tenantId, ...columnOf(ref) } }));
      const attempt = existing ? documentFlows(existing).length + 1 : 1;
      const flow = await createFlow(tx, {
        tenantId,
        eInvoiceId,
        kind: EInvoiceFlowKind.DOCUMENT,
        sourceKey: `document:${attempt}`,
        xml: renderCii(document, routing),
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.EInvoiceSent,
          entityType:
            ref.kind === 'invoice'
              ? AuditLogEntityType.Invoice
              : AuditLogEntityType.CreditNote,
          entityId: ref.id,
          metadata: {
            number: document.number,
            electronicAddress: routing.buyer.value,
            attempt,
          },
        },
      ]);

      return flow.id;
    });
  }

  /**
   * The documents issued since a date that nobody sent. A credit note follows
   * its invoice: it has no meaning for a platform that does not have it.
   */
  async *findUnsent(since: Date): AsyncGenerator<DocumentRef> {
    const tenantId = this.tenantContext.getTenantId();
    const page = (id: number, take: number) => ({
      where: {
        tenantId,
        id: { gt: id },
        issuedAt: { gte: since },
        eInvoice: null,
      },
      orderBy: { id: 'asc' as const },
      take,
      select: { id: true },
    });

    for await (const { id } of readInBatches((after, take) => {
      const { where, ...rest } = page(after, take);

      return this.prisma.invoice.findMany({
        ...rest,
        where: { ...where, status: { not: InvoiceStatus.VOID } },
      });
    })) {
      yield { kind: 'invoice', id };
    }

    for await (const { id } of readInBatches((after, take) => {
      const { where, ...rest } = page(after, take);

      return this.prisma.creditNote.findMany({
        ...rest,
        where: {
          ...where,
          invoice: {
            eInvoice: { statusCode: { not: null, notIn: [...CANCELING] } },
          },
        },
      });
    })) {
      yield { kind: 'creditNote', id };
    }
  }

  check(ref: DocumentRef): Promise<Pick<Prepared, 'document' | 'missing'>> {
    return this.prepare(this.prisma, ref);
  }

  /** Puts back in the queue the payments that the platform did not accept. */
  async retryPayments(invoiceId: number): Promise<number[]> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      await lockInvoice(tx, tenantId, invoiceId);
      const failed = await tx.eInvoiceFlow.findMany({
        where: {
          tenantId,
          eInvoice: { invoiceId },
          kind: EInvoiceFlowKind.PAYMENT,
          status: EInvoiceFlowStatus.FAILED,
        },
        orderBy: { id: 'asc' },
        select: { id: true },
      });

      for (const { id } of failed) {
        await tx.eInvoiceFlow.update({
          where: { id },
          data: {
            status: EInvoiceFlowStatus.QUEUED,
            // Another file for the platform, which refused the first one.
            trackingId: randomUUID(),
            flowId: null,
            attempts: 0,
            runAfter: new Date(),
            error: null,
          },
        });
      }

      return failed.map(({ id }) => id);
    });
  }

  /**
   * Puts in the queue the money received or given back since the last time, for
   * the invoices whose VAT is due on payment. Returns how many movements.
   */
  async queuePayments(): Promise<number> {
    const tenantId = this.tenantContext.getTenantId();
    let queued = 0;

    for await (const { invoiceId } of readInBatches((id, take) =>
      this.prisma.eInvoice.findMany({
        where: {
          tenantId,
          id: { gt: id },
          invoiceId: { not: null },
          statusCode: { not: null, notIn: [...CANCELING] },
          invoice: { payments: { some: { status: 'SUCCESS' } } },
        },
        orderBy: { id: 'asc' },
        take,
        select: { id: true, invoiceId: true },
      }),
    )) {
      queued += await this.queuePaymentsOf(tenantId, invoiceId!);
    }

    return queued;
  }

  private async queuePaymentsOf(
    tenantId: number,
    invoiceId: number,
  ): Promise<number> {
    const find = (client: Client) =>
      client.eInvoice.findUniqueOrThrow({
        where: { invoiceId, tenantId },
        include: {
          flows: { select: { sourceKey: true } },
          events: { orderBy: { occurredAt: 'asc' }, take: 1 },
          invoice: { include: { payments: true, refunds: true } },
        },
      });
    const untold = (found: Awaited<ReturnType<typeof find>>) =>
      untoldMovements(found.invoice!, toldKeys(found.flows));

    // Most invoices have nothing new: they are not locked.
    if (untold(await find(this.prisma)).length === 0) {
      return 0;
    }

    return this.prisma.$transaction(async (tx) => {
      await lockInvoice(tx, tenantId, invoiceId);
      const eInvoice = await find(tx);
      const { document, routing } = await this.prepare(tx, {
        kind: 'invoice',
        id: invoiceId,
      });
      const { snapshot, totals } = document;

      if (
        !routing ||
        !isInForce(eInvoice.statusCode) ||
        !isVatDueOnPayment(snapshot) ||
        processingOf(snapshot) !== 'B2B'
      ) {
        return 0;
      }

      const movements = untold(eInvoice);
      let told = toldAmount(eInvoice.invoice!, toldKeys(eInvoice.flows));

      for (const { key, amount, at } of movements) {
        await createFlow(tx, {
          tenantId,
          eInvoiceId: eInvoice.id,
          kind: EInvoiceFlowKind.PAYMENT,
          sourceKey: key,
          xml: renderCollected(document, routing, {
            amounts: splitByRate(totals, told, amount),
            collectedAt: at,
            depositedAt: eInvoice.events[0].occurredAt,
            now: new Date(),
          }),
        });
        told += amount;
      }

      return movements.length;
    });
  }

  private async prepare(client: Client, ref: DocumentRef): Promise<Prepared> {
    const tenantId = this.tenantContext.getTenantId();
    const { document, isFrozen } = await (
      ref.kind === 'invoice' ? readInvoice : readCreditNote
    )(client, tenantId, ref.id);
    const missing = missingItems({
      ...document,
      snapshot: isFrozen ? document.snapshot : null,
    });

    if (missing.length > 0) {
      return { document, missing, routing: null };
    }

    const [account, customer] = await Promise.all([
      client.eInvoicingAccount.findUnique({ where: { tenantId } }),
      client.customer.findFirstOrThrow({
        where: {
          tenantId,
          invoices: { some: { id: await this.invoiceIdOf(client, ref) } },
        },
        select: { electronicAddress: true },
      }),
    ]);
    const routing = routingOf(document.snapshot, account, customer);

    return {
      document,
      missing: routing ? [] : ['ELECTRONIC_ADDRESS'],
      routing,
    };
  }

  /** The reason why a document cannot be sent now, or null. */
  private async whyNotSendable(
    client: Client,
    ref: DocumentRef,
    eInvoice: WithFlows | null,
  ): Promise<string | null> {
    const last = eInvoice && lastSending(eInvoice);

    if (
      eInvoice?.statusCode != null ||
      (last && last.status !== EInvoiceFlowStatus.FAILED)
    ) {
      return 'The platform already has this document';
    }

    if (ref.kind === 'invoice') {
      return null;
    }

    const invoice = await client.eInvoice.findUnique({
      where: { invoiceId: await this.invoiceIdOf(client, ref) },
      select: { statusCode: true },
    });

    if (invoice?.statusCode && CANCELING.includes(invoice.statusCode)) {
      return 'The invoice was refused or rejected: its credit note stays in the company';
    }

    return isInForce(invoice?.statusCode ?? null)
      ? null
      : 'The platform must have the invoice before its credit note';
  }

  async invoiceIdOf(client: Client, ref: DocumentRef): Promise<number> {
    if (ref.kind === 'invoice') {
      return ref.id;
    }

    const tenantId = this.tenantContext.getTenantId();
    const creditNote = await client.creditNote.findFirst({
      where: { id: ref.id, tenantId },
      select: { invoiceId: true },
    });

    if (!creditNote) {
      throw new NotFoundException(`Credit note with id=${ref.id} not found`);
    }

    return creditNote.invoiceId;
  }
}

function columnOf({ kind, id }: DocumentRef) {
  return kind === 'invoice' ? { invoiceId: id } : { creditNoteId: id };
}

function documentFlows({ flows }: WithFlows): EInvoiceFlow[] {
  return flows.filter(({ kind }) => kind === EInvoiceFlowKind.DOCUMENT);
}

function lastSending(eInvoice: WithFlows): EInvoiceFlow | undefined {
  return documentFlows(eInvoice)
    .sort((a, b) => a.id - b.id)
    .at(-1);
}

function toldKeys(flows: { sourceKey: string }[]): Set<string> {
  return new Set(flows.map(({ sourceKey }) => sourceKey));
}

function createFlow(
  tx: Client,
  {
    xml,
    ...data
  }: Pick<EInvoiceFlow, 'tenantId' | 'eInvoiceId' | 'kind' | 'sourceKey'> & {
    xml: string;
  },
): Promise<EInvoiceFlow> {
  const content = Buffer.from(xml, 'utf8');

  return tx.eInvoiceFlow.create({
    data: {
      ...data,
      content,
      sha256: createHash('sha256').update(content).digest('hex'),
    },
  });
}

function incomplete(): ConflictException {
  return new ConflictException(
    'This document lacks information that an electronic invoice needs',
  );
}
