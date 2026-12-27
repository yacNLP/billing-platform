import { Prisma, Refund } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockInvoice, settleInvoice } from '../invoices/invoice-settlement';

/**
 * A refund reserves its money on the invoice as soon as it is asked, so that
 * nobody gives it back twice. It counts as money that left only once it is
 * confirmed: at once by hand, when Stripe says so online.
 *
 * - `onlineStatus` null: by hand
 * - PENDING: asked, not confirmed. Canceled afterwards, it never happened
 * - SUCCEEDED: confirmed at `refundedAt`. Canceled afterwards, it happened, then
 *   the money came back at `canceledAt`
 */
export const CONFIRMED_REFUND = {
  OR: [{ onlineStatus: null }, { onlineStatus: 'SUCCEEDED' }],
} satisfies Prisma.RefundWhereInput;

export const RESERVED_REFUND = {
  onlineStatus: 'PENDING',
  canceledAt: null,
} satisfies Prisma.RefundWhereInput;

/** Gives the money back to its invoice. Nothing if it was already done. */
export async function cancelRefund(
  tx: Prisma.TransactionClient,
  auditLogs: AuditLogsService,
  refund: Refund,
  reason: string,
): Promise<void> {
  const invoice = await lockInvoice(tx, refund.tenantId, refund.invoiceId);
  const canceledAt = new Date();
  const { count } = await tx.refund.updateMany({
    where: { id: refund.id, canceledAt: null },
    data: { canceledAt, cancelReason: reason },
  });

  if (count === 0) {
    return;
  }

  await settleInvoice(tx, invoice, { paid: refund.amount }, canceledAt);
  await auditLogs.recordIn(tx, [
    {
      action: AuditLogAction.RefundCanceled,
      entityType: AuditLogEntityType.Refund,
      entityId: refund.id,
      metadata: {
        invoiceId: refund.invoiceId,
        invoiceNumber: invoice.invoiceNumber,
        paymentId: refund.paymentId,
        amount: refund.amount,
        currency: refund.currency,
        reason,
      },
    },
  ]);
}
