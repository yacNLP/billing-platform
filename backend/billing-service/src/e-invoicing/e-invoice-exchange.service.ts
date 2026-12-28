import { ConflictException, Injectable, Logger } from '@nestjs/common';
import {
  EInvoiceFlowKind,
  EInvoiceFlowStatus,
  EInvoicingAccount,
} from '@prisma/client';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { errorMessage } from '../common/error.util';
import { processEach, summarize } from '../common/process-each';
import { TenantContext } from '../common/tenant/tenant.context';
import type { DocumentSnapshot } from '../invoices/invoice-snapshot';
import { reportError } from '../monitoring/error-reporting';
import { PrismaService } from '../prisma.service';
import { CREDIT_NOTE_TYPE, INVOICE_TYPE, processingOf } from './cii';
import type { EInvoiceResponse } from './dto/e-invoicing-response.dto';
import {
  DocumentRef,
  EInvoiceDocumentsService,
} from './e-invoice-documents.service';
import { EInvoicingAccountService } from './e-invoicing-account.service';
import { LifecycleMessage, parseLifecycle } from './lifecycle';
import {
  FLOW_TYPES,
  PlatformClient,
  PlatformCredentials,
  PlatformError,
  PlatformFlow,
} from './platform-client.service';
import { CANCELING, isInForce, REJECTED } from './statuses';
import { xmlNameOf } from './readiness';

const MINUTE_MS = 60_000;
/** Minutes before each new attempt, the last one being repeated for ever. */
const RETRY_DELAYS = [5, 30, 120, 720];
/** A process that stops while it sends leaves the file to another one. */
const RESERVATION_MS = 5 * MINUTE_MS;
/** The clock of the platform, and its slower writes. */
const SYNC_MARGIN_MS = 10 * MINUTE_MS;
/** In a row. */
const MAX_SILENCES = 3;
const MAX_PAGES = 1000;
/** The reasons of a platform that has the same document already. */
const DUPLICATES = ['DOUBLON', 'REJ_UNI'];

/** Exchanges with the platform of the current company. */
@Injectable()
export class EInvoiceExchangeService {
  private readonly logger = new Logger(EInvoiceExchangeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly accounts: EInvoicingAccountService,
    private readonly documents: EInvoiceDocumentsService,
    private readonly platform: PlatformClient,
  ) {}

  /**
   * The job. It first reads what the platform says, because a credit note and a
   * payment wait for the invoice to be deposited.
   */
  async run(): Promise<JobSummary> {
    const account = await this.findAccount();

    if (!account) {
      return { scanned: 0, updated: 0, skipped: 0, failed: 0 };
    }

    const credentials = this.accounts.credentialsOf(account);
    const statuses = await this.readStatuses(account, credentials);
    let blocked = 0;

    if (account.isAutomatic) {
      for await (const ref of this.documents.findUnsent(account.sendsFrom)) {
        const { missing } = await this.documents.check(ref);

        if (missing.length > 0) {
          blocked += 1;
        } else {
          await this.documents.queue(ref);
        }
      }
    }

    await this.documents.queuePayments();
    const due = await this.prisma.eInvoiceFlow.findMany({
      where: {
        tenantId: account.tenantId,
        status: EInvoiceFlowStatus.QUEUED,
        runAfter: { lte: new Date() },
      },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    let silences = 0;
    const sent = await processEach(
      due,
      'e-invoice',
      this.logger,
      async ({ id }) => {
        // The platform is down: the others wait for the next time.
        if (silences >= MAX_SILENCES) {
          return false;
        }

        try {
          const isSent = await this.deliver(id, credentials);
          silences = 0;
          return isSent;
        } catch (error: unknown) {
          silences +=
            error instanceof PlatformError && !isRefusal(error) ? 1 : 0;
          throw error;
        }
      },
    );

    return summarize(
      'exchange-e-invoices',
      due.length + statuses + blocked,
      { ...sent, updated: sent.updated + statuses },
      this.logger,
    );
  }

  /** Reads the news now, and sends what waits. */
  async sync(): Promise<JobSummary> {
    if (!(await this.findAccount())) {
      throw notConnected();
    }

    return this.run();
  }

  /** Sends one document at once. A platform that is down gets it later. */
  async send(ref: DocumentRef): Promise<EInvoiceResponse> {
    const account = await this.requireAccount(ref);
    await this.deliverNow([await this.documents.queue(ref)], account);

    return this.documents.find(ref);
  }

  async retryPayments(invoiceId: number): Promise<EInvoiceResponse> {
    const ref: DocumentRef = { kind: 'invoice', id: invoiceId };
    const account = await this.requireAccount(ref);
    await this.deliverNow(
      await this.documents.retryPayments(invoiceId),
      account,
    );

    return this.documents.find(ref);
  }

  private async deliverNow(
    flowIds: number[],
    account: EInvoicingAccount,
  ): Promise<void> {
    const credentials = this.accounts.credentialsOf(account);

    for (const id of flowIds) {
      try {
        await this.deliver(id, credentials);
      } catch (error: unknown) {
        // It is written on the document, which the caller gets.
        if (!(error instanceof PlatformError)) {
          throw error;
        }
      }
    }
  }

  /** To send a document, which must exist. */
  private async requireAccount(ref: DocumentRef): Promise<EInvoicingAccount> {
    await this.documents.check(ref);
    const account = await this.findAccount();

    if (!account) {
      throw notConnected();
    }

    return account;
  }

  private findAccount(): Promise<EInvoicingAccount | null> {
    return this.platform.settings
      ? this.prisma.eInvoicingAccount.findUnique({
          where: { tenantId: this.tenantContext.getTenantId() },
        })
      : Promise.resolve(null);
  }

  /** One attempt. False when another process has the file. */
  private async deliver(
    id: number,
    credentials: PlatformCredentials,
  ): Promise<boolean> {
    const now = new Date();
    const waiting = {
      id,
      tenantId: this.tenantContext.getTenantId(),
      status: EInvoiceFlowStatus.QUEUED,
    };
    const reserved = await this.prisma.eInvoiceFlow.updateMany({
      where: { ...waiting, runAfter: { lte: now } },
      data: {
        attempts: { increment: 1 },
        runAfter: new Date(now.getTime() + RESERVATION_MS),
      },
    });

    if (reserved.count === 0) {
      return false;
    }

    const flow = await this.prisma.eInvoiceFlow.findUniqueOrThrow({
      where: { id },
      include: {
        eInvoice: {
          include: {
            invoice: { select: { invoiceNumber: true, snapshot: true } },
            creditNote: { select: { creditNoteNumber: true, snapshot: true } },
          },
        },
      },
    });
    const { invoice, creditNote } = flow.eInvoice;
    const number = invoice?.invoiceNumber ?? creditNote!.creditNoteNumber;
    const snapshot = (invoice ?? creditNote!).snapshot as DocumentSnapshot;
    const isDocument = flow.kind === EInvoiceFlowKind.DOCUMENT;

    try {
      // An earlier attempt may have arrived without its answer coming back.
      const known =
        flow.attempts > 1
          ? await this.platform.findByTrackingId(credentials, {
              trackingId: flow.trackingId,
              flowType: isDocument ? FLOW_TYPES.DOCUMENT : FLOW_TYPES.LIFECYCLE,
            })
          : null;
      const flowId =
        known?.flowId ??
        (await this.platform.submit(credentials, {
          trackingId: flow.trackingId,
          name: isDocument
            ? xmlNameOf(number)
            : xmlNameOf(`${number}-${flow.sourceKey.replace(/:/g, '-')}`),
          syntax: isDocument ? 'CII' : 'CDAR',
          processing: processingOf(snapshot),
          content: flow.content,
        }));
      await this.prisma.eInvoiceFlow.updateMany({
        where: waiting,
        data: {
          status: EInvoiceFlowStatus.SENT,
          flowId,
          sentAt: new Date(),
          error: null,
        },
      });

      return true;
    } catch (error: unknown) {
      const delay =
        RETRY_DELAYS[Math.min(flow.attempts, RETRY_DELAYS.length) - 1];
      await this.prisma.eInvoiceFlow.updateMany({
        where: waiting,
        data: {
          error: errorMessage(error).slice(0, 500),
          ...(isRefusal(error)
            ? { status: EInvoiceFlowStatus.FAILED }
            : { runAfter: new Date(Date.now() + delay * MINUTE_MS) }),
        },
      });
      throw error;
    }
  }

  /** Returns how many files said something new. */
  private async readStatuses(
    account: EInvoicingAccount,
    credentials: PlatformCredentials,
  ): Promise<number> {
    const startedAt = new Date();
    const updatedAfter = new Date(
      account.syncedUntil.getTime() - SYNC_MARGIN_MS,
    );
    let news = 0;
    let cursor: string | undefined;

    for (let page = 0; ; page += 1) {
      const { results, nextCursor } = await this.platform.search(
        credentials,
        { updatedAfter },
        cursor,
      );

      for (const flow of results) {
        news += (await this.readFlow(account.tenantId, credentials, flow))
          ? 1
          : 0;
      }

      if (!nextCursor || results.length === 0) {
        break;
      }

      if (nextCursor === cursor || page >= MAX_PAGES) {
        throw new Error('The platform repeats its answers');
      }

      cursor = nextCursor;
    }

    // Only once everything was read, in whatever order it came.
    await this.prisma.eInvoicingAccount.updateMany({
      where: { id: account.id },
      data: { syncedUntil: startedAt, lastSyncAt: startedAt },
    });

    return news;
  }

  private async readFlow(
    tenantId: number,
    credentials: PlatformCredentials,
    flow: PlatformFlow,
  ): Promise<boolean> {
    const isLifecycle = flow.flowType === FLOW_TYPES.LIFECYCLE;
    const own = await this.prisma.eInvoiceFlow.findFirst({
      where: {
        tenantId,
        // A status can repeat the tracking identifier of its invoice.
        kind: isLifecycle
          ? EInvoiceFlowKind.PAYMENT
          : EInvoiceFlowKind.DOCUMENT,
        OR: [
          { flowId: flow.flowId },
          ...(isUuid(flow.trackingId) ? [{ trackingId: flow.trackingId }] : []),
        ],
      },
      select: { id: true },
    });

    if (own) {
      return this.readAcknowledgement(own.id, flow);
    }

    if (!isLifecycle || flow.acknowledgement.status === 'Error') {
      return false;
    }

    const isKnown = await this.prisma.eInvoiceEvent.count({
      where: { tenantId, externalId: flow.flowId },
    });

    if (isKnown > 0) {
      return false;
    }

    const xml = await this.platform.download(credentials, flow.flowId);
    let message: LifecycleMessage;

    try {
      message = parseLifecycle(xml);
    } catch (error: unknown) {
      // Reading it again would not change it, nor should it hide the others.
      reportError(error, { operation: 'e-invoice status', tenantId });
      this.logger.error(
        `unreadable status flowId=${flow.flowId}: ${errorMessage(error)}`,
      );
      return false;
    }

    return this.recordStatus(tenantId, flow.flowId, message);
  }

  /** What the platform thinks of a file that the company sent. */
  private async readAcknowledgement(
    id: number,
    { flowId, acknowledgement: { status, details } }: PlatformFlow,
  ): Promise<boolean> {
    if (status === 'Pending') {
      return false;
    }

    const isAccepted = status === 'Ok';
    const { count } = await this.prisma.eInvoiceFlow.updateMany({
      where: {
        id,
        status: { in: [EInvoiceFlowStatus.QUEUED, EInvoiceFlowStatus.SENT] },
      },
      data: {
        flowId,
        status: isAccepted
          ? EInvoiceFlowStatus.ACCEPTED
          : EInvoiceFlowStatus.FAILED,
        error: isAccepted
          ? null
          : (details ?? [])
              .map(({ reasonCode, reasonMessage }) =>
                [reasonCode, reasonMessage].filter(Boolean).join(': '),
              )
              .join('\n')
              .slice(0, 1000) || 'Refused without a reason',
      },
    });

    return count > 0;
  }

  /** Adds a status to the history of its document, once. */
  private async recordStatus(
    tenantId: number,
    externalId: string,
    message: LifecycleMessage,
  ): Promise<boolean> {
    const { documentNumber, typeCode, code, reasons, occurredAt } = message;

    if (![null, INVOICE_TYPE, CREDIT_NOTE_TYPE].includes(typeCode)) {
      return false;
    }

    return this.prisma.$transaction(async (tx) => {
      const found = await tx.eInvoice.findFirst({
        where: {
          tenantId,
          ...(typeCode === CREDIT_NOTE_TYPE
            ? { creditNote: { creditNoteNumber: documentNumber } }
            : { invoice: { invoiceNumber: documentNumber } }),
        },
        select: {
          id: true,
          invoice: { select: { snapshot: true } },
          creditNote: { select: { snapshot: true } },
        },
      });

      const snapshot = (found?.invoice ?? found?.creditNote)
        ?.snapshot as DocumentSnapshot | null;

      // The company may send others with another tool.
      if (
        !found ||
        (message.sellerSiren && message.sellerSiren !== snapshot?.seller.siren)
      ) {
        return false;
      }

      await tx.$queryRaw`
        SELECT "id" FROM "EInvoice" WHERE "id" = ${found.id} FOR UPDATE`;
      const { count } = await tx.eInvoiceEvent.createMany({
        data: [
          {
            tenantId,
            eInvoiceId: found.id,
            externalId,
            code,
            reasons: reasons,
            occurredAt,
          },
        ],
        skipDuplicates: true,
      });

      if (count === 0) {
        return false;
      }

      const { statusCode, statusAt } = await tx.eInvoice.findUniqueOrThrow({
        where: { id: found.id },
      });
      const isDuplicate =
        code === REJECTED &&
        isInForce(statusCode) &&
        reasons.some((reason) => DUPLICATES.includes(reason.code ?? ''));

      // The statuses can come in any order. A refusal is final, and a second
      // copy that is rejected says nothing about the first one.
      if (
        !isDuplicate &&
        (statusCode === null ||
          (!CANCELING.includes(statusCode) &&
            (CANCELING.includes(code) || occurredAt >= statusAt!)))
      ) {
        await tx.eInvoice.update({
          where: { id: found.id },
          data: { statusCode: code, statusAt: occurredAt },
        });
      }

      return true;
    });
  }
}

/** The platform does not want this file, and never will. */
function isRefusal(error: unknown): boolean {
  return error instanceof PlatformError && error.kind === 'refused';
}

function isUuid(value: string | null | undefined): value is string {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value ?? '');
}

function notConnected(): ConflictException {
  return new ConflictException(
    'Connect the company to the e-invoicing platform first',
  );
}
