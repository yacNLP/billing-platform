import { Injectable, OnModuleInit } from '@nestjs/common';
import { InvoiceStatus, OnlinePaymentStatus } from '@prisma/client';
import { TenantWork } from '../common/tenant/tenant-work';
import {
  EmailOutboxService,
  type EmailKind,
  type EmailVerdict,
  type WaitingEmail,
} from '../email/email-outbox.service';
import { PrismaService } from '../prisma.service';
import { InvoiceEmailService } from './invoice-email.service';
import { remainingAmount } from './invoice-settlement';

const KINDS: EmailKind[] = ['invoice', 'invoice_reminder', 'payment_failure'];

/**
 * Reads the invoice again just before each attempt to send an email about it.
 * The rules of the jobs that queue these emails still have to be true.
 */
@Injectable()
export class InvoiceEmailCheckService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: EmailOutboxService,
    private readonly tenantWork: TenantWork,
  ) {}

  onModuleInit(): void {
    this.outbox.checkBeforeSending(KINDS, (email) => this.check(email));
  }

  private async check(email: WaitingEmail): Promise<EmailVerdict> {
    const invoice = await this.prisma.invoice.findFirstOrThrow({
      where: { id: email.invoiceId!, tenantId: email.tenantId },
      include: {
        customer: true,
        tenant: { select: { settings: true } },
        regularizations: { where: { resolvedAt: null }, select: { id: true } },
        onlinePayments: {
          where: { status: OnlinePaymentStatus.PROCESSING },
          select: { id: true },
        },
      },
    });
    const { settings } = invoice.tenant;
    const isAboutMoney = email.kind !== 'invoice';
    const remaining = remainingAmount(invoice);

    // Somebody can choose to send a void invoice, but not by surprise.
    if (
      invoice.status === InvoiceStatus.VOID &&
      (isAboutMoney || !invoice.voidedAt || invoice.voidedAt > email.createdAt)
    ) {
      return { outdated: 'This invoice was canceled' };
    }

    if (isAboutMoney) {
      if (invoice.status === InvoiceStatus.PAID || remaining <= 0) {
        return { outdated: 'Nothing remains to pay on this invoice' };
      }

      if (invoice.regularizations.length > 0) {
        return { outdated: 'This invoice waits for a decision' };
      }

      if (invoice.onlinePayments.length > 0) {
        return { outdated: 'A payment of this invoice is in progress' };
      }
    }

    if (
      email.kind === 'invoice_reminder' &&
      !(
        settings?.remindersSince &&
        settings.reminderDays.includes(email.reminderDay!) &&
        invoice.customer.areRemindersEnabled
      )
    ) {
      return { outdated: 'The reminders were turned off' };
    }

    if (
      email.kind === 'invoice' &&
      email.requestedByUserId === null &&
      !settings?.autoSendInvoicesSince
    ) {
      return { outdated: 'The sending of the new invoices was turned off' };
    }

    if (email.statedAmount === remaining) {
      return {};
    }

    const emails = await this.tenantWork.resolve(
      InvoiceEmailService,
      email.tenantId,
    );

    return {
      rewritten: await emails.write(invoice, {
        isPaymentFailure: email.kind === 'payment_failure',
        reminderDay: email.reminderDay ?? undefined,
      }),
    };
  }
}
