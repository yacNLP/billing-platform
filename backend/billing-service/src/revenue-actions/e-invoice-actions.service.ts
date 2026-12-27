import { Injectable } from '@nestjs/common';
import {
  EInvoiceFlowKind,
  EInvoiceFlowStatus,
  InvoiceStatus,
} from '@prisma/client';
import { TenantContext } from '../common/tenant/tenant.context';
import {
  DocumentRef,
  EInvoiceDocumentsService,
} from '../e-invoicing/e-invoice-documents.service';
import { CANCELING, TO_ANSWER } from '../e-invoicing/statuses';
import { PrismaService } from '../prisma.service';
import { RevenueActionResponseDto } from './dto/revenue-action-response.dto';
import { RevenueActionSeverity } from './revenue-action-severity.enum';
import { RevenueActionType } from './revenue-action-type.enum';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Nothing solves a refused credit note: it is only shown for a while. */
const CREDIT_NOTE_DAYS = 30;
const MAX_BLOCKED = 50;

type Problem = 'canceled' | 'question' | 'not-sent' | 'payment' | 'incomplete';

const TEXTS: Record<Problem, { title: string; suggestedAction: string }> = {
  canceled: {
    title: 'Electronic invoice refused',
    suggestedAction: 'Credit it in full, then issue a new one',
  },
  question: {
    title: 'The customer has a question on an electronic invoice',
    suggestedAction: 'Read the reason, then answer the customer',
  },
  'not-sent': {
    title: 'Electronic invoice not accepted by the platform',
    suggestedAction: 'Read the reason, then send it again',
  },
  payment: {
    title: 'Payment not accepted by the platform',
    suggestedAction: 'Read the reason, then send it again',
  },
  incomplete: {
    title: 'Electronic invoice that cannot be sent',
    suggestedAction:
      'Complete the settings or the customer, credit it, then issue a new one',
  },
};

/** The electronic invoices that nothing will solve without somebody. */
@Injectable()
export class EInvoiceActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly documents: EInvoiceDocumentsService,
  ) {}

  async findAll(): Promise<RevenueActionResponseDto[]> {
    const [reported, blocked] = await Promise.all([
      this.findReported(),
      this.findBlocked(),
    ]);

    return [...reported, ...blocked];
  }

  private async findReported(): Promise<RevenueActionResponseDto[]> {
    const eInvoices = await this.prisma.eInvoice.findMany({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        AND: [
          {
            OR: [
              { statusCode: { in: [...CANCELING, ...TO_ANSWER] } },
              { flows: { some: { status: EInvoiceFlowStatus.FAILED } } },
            ],
          },
          {
            OR: [
              // Crediting it in full is the answer.
              { invoice: { status: { not: InvoiceStatus.VOID } } },
              {
                creditNote: {
                  issuedAt: {
                    gt: new Date(Date.now() - CREDIT_NOTE_DAYS * DAY_MS),
                  },
                },
              },
            ],
          },
        ],
      },
      orderBy: { id: 'asc' },
      include: {
        flows: {
          orderBy: { id: 'asc' },
          select: { kind: true, status: true },
        },
        invoice: true,
        creditNote: true,
      },
    });

    return eInvoices.flatMap(
      ({ id, statusCode, flows, invoice, creditNote }) => {
        const sending = flows
          .filter(({ kind }) => kind === EInvoiceFlowKind.DOCUMENT)
          .at(-1);
        const problem: Problem | null =
          statusCode !== null && CANCELING.includes(statusCode)
            ? 'canceled'
            : statusCode !== null && TO_ANSWER.includes(statusCode)
              ? 'question'
              : statusCode === null &&
                  sending?.status === EInvoiceFlowStatus.FAILED
                ? 'not-sent'
                : flows.some(
                      ({ kind, status }) =>
                        kind === EInvoiceFlowKind.PAYMENT &&
                        status === EInvoiceFlowStatus.FAILED,
                    )
                  ? 'payment'
                  : null;

        return problem
          ? [
              toAction(`e-invoice:${id}:${problem}`, problem, {
                invoiceId: invoice?.id ?? creditNote!.invoiceId,
                number: invoice?.invoiceNumber ?? creditNote!.creditNoteNumber,
                amount: invoice?.amountDue ?? creditNote!.amount,
                currency: (invoice ?? creditNote!).currency,
              }),
            ]
          : [];
      },
    );
  }

  /** The documents that the automatic sending leaves aside. */
  private async findBlocked(): Promise<RevenueActionResponseDto[]> {
    const tenantId = this.tenantContext.getTenantId();
    const account = await this.prisma.eInvoicingAccount.findUnique({
      where: { tenantId },
      select: { isAutomatic: true, sendsFrom: true },
    });
    const actions: RevenueActionResponseDto[] = [];

    if (!account?.isAutomatic) {
      return actions;
    }

    for await (const ref of this.documents.findUnsent(account.sendsFrom)) {
      const blocked = await this.toBlocked(ref);

      if (blocked) {
        actions.push(blocked);
      }

      if (actions.length === MAX_BLOCKED) {
        break;
      }
    }

    return actions;
  }

  private async toBlocked(
    ref: DocumentRef,
  ): Promise<RevenueActionResponseDto | null> {
    const { document, missing } = await this.documents.check(ref);

    if (missing.length === 0) {
      return null;
    }

    return toAction(`e-invoice-blocked:${ref.kind}:${ref.id}`, 'incomplete', {
      invoiceId: await this.documents.invoiceIdOf(this.prisma, ref),
      number: document.number,
      amount: document.totals.amount,
      currency: document.currency,
    });
  }
}

function toAction(
  key: string,
  problem: Problem,
  document: {
    invoiceId: number;
    number: string;
    amount: number;
    currency: string;
  },
): RevenueActionResponseDto {
  const { title, suggestedAction } = TEXTS[problem];

  return {
    key,
    severity: RevenueActionSeverity.HIGH,
    type: RevenueActionType.E_INVOICE,
    title,
    description: `Electronic document ${document.number}`,
    entityType: 'invoice',
    entityId: document.invoiceId,
    amount: document.amount,
    currency: document.currency,
    suggestedAction,
    createdFromRule: 'e-invoice',
    metadata: { problem, number: document.number },
  };
}
